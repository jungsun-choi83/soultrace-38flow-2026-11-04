// Runs the app's real pages, loaders and components in Node tests. Only the request
// edges are replaced: the Supabase clients, cookies and the locale context.
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const state = (globalThis.__appHarness = { client: null, admin: null, cookies: {}, lang: "ko" });

const STUBS = {
  "server-only": "",
  "next/headers": "exports.cookies = async () => ({ get: (name) => { const value = globalThis.__appHarness.cookies[name]; return value ? { name, value } : undefined; }, getAll: () => [] });",
  "lib/supabase-auth-server.ts": "exports.createSupabaseAuthServerClient = async () => globalThis.__appHarness.client;",
  "lib/supabase-server.ts": "exports.createSupabaseServerClient = () => globalThis.__appHarness.admin;",
  "components/locale-provider.tsx": "exports.useLocale = () => ({ lang: globalThis.__appHarness.lang, locale: globalThis.__appHarness.lang, setLang() {}, setLocale() {}, t: (key) => key, messages: {} });",
};

function appFile(specifier, parentURL) {
  let base = null;
  if (specifier.startsWith("@/")) base = path.join(ROOT, specifier.slice(2));
  else if (specifier.startsWith(".") && parentURL?.startsWith("file:")) base = path.resolve(path.dirname(fileURLToPath(parentURL)), specifier);
  if (!base || base.includes("node_modules")) return null;
  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((file) => /\.(tsx?|json)$/.test(file) && existsSync(file)) ?? null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(STUBS, specifier)) return { url: `stub:${specifier}`, format: "commonjs", shortCircuit: true };
    const file = appFile(specifier, context.parentURL);
    if (!file) return next(specifier, context);
    const key = path.relative(ROOT, file).replaceAll("\\", "/");
    if (Object.hasOwn(STUBS, key)) return { url: `stub:${key}`, format: "commonjs", shortCircuit: true };
    return { url: pathToFileURL(file).href, shortCircuit: true };
  },
  load(url, context, next) {
    if (url.startsWith("stub:")) return { format: "commonjs", source: STUBS[url.slice(5)], shortCircuit: true };
    if (!/\.tsx?$/.test(url) || url.includes("node_modules")) return next(url, context);
    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    return { format: "commonjs", source: outputText, shortCircuit: true };
  },
});

const require = createRequire(import.meta.url);

/** @param {string} file Path from the project root, e.g. "app/dashboard/page.tsx". @returns {any} */
export function loadApp(file) {
  return require(path.join(ROOT, file));
}

/**
 * One request. `tables` and `rpcs` map a name to rows, or to `{ error: { code } }`.
 * @param {{ signedIn?: boolean, tables?: Record<string, any>, rpcs?: Record<string, any>, remembered?: string, userId?: string, cookies?: Record<string, string>, admin?: any, lang?: "ko" | "en" }} options
 * @returns {{ calls: string[], client: any }} the tables and functions that were read, and the client
 */
export function fakeRequest({ signedIn = true, tables = {}, rpcs = {}, remembered, userId = "user-1", cookies = {}, admin = null, lang = "ko" } = {}) {
  const calls = [];
  const answer = (value) => (value && !Array.isArray(value) && value.error ? { data: null, error: value.error } : { data: value ?? [], error: null });
  const query = (name) => {
    calls.push(name);
    const filters = [];
    const chain = {
      select: () => chain, order: () => chain, limit: () => chain,
      eq: (column, value) => { filters.push((row) => row[column] === value); return chain; },
      in: (column, values) => { filters.push((row) => values.includes(row[column])); return chain; },
      maybeSingle: () => Promise.resolve(chain).then(({ data, error }) => ({ data: data?.[0] ?? null, error })),
      then: (resolve, reject) => {
        const result = answer(tables[name]);
        if (result.data) result.data = result.data.filter((row) => filters.every((keep) => keep(row)));
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return chain;
  };
  state.cookies = remembered ? { ...cookies, soultrace_pet: remembered } : cookies;
  state.admin = admin;
  state.lang = lang;
  state.client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: userId, email: "owner@example.test" } : null } }) },
    from: query,
    rpc: async (name) => { calls.push(name); return answer(rpcs[name]); },
    storage: { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://media.test/${p}`, error: null })), error: null }) }) },
  };
  return { calls, client: state.client };
}

/** Runs a page: where it redirected, or the name and props of the component it shows. */
export async function openPage(file, params = {}) {
  try {
    const element = await loadApp(file).default({ searchParams: Promise.resolve(params) });
    return { shows: element.type.name, props: element.props };
  } catch (error) {
    const digest = String(error?.digest ?? "");
    if (!digest.startsWith("NEXT_")) throw error;
    return digest.startsWith("NEXT_REDIRECT") ? { redirect: digest.split(";").slice(2, -2).join(";") } : { notFound: true };
  }
}

export function renderHtml(Component, props) {
  const { createElement } = require("react");
  const { PathnameContext, SearchParamsContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const page = createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, createElement(Component, props));
  return require("react-dom/server").renderToStaticMarkup(createElement(PathnameContext.Provider, { value: "/" }, page));
}
