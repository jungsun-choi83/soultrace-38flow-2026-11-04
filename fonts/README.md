# Self-hosted fonts

These are the same files Google Fonts serves, kept here so builds and first dev
loads do not need the network (`next/font/google` downloaded 649 files each time).

- One folder per family: the `.woff2` slices, a CSS module and the `OFL.txt` licence.
- Korean families are split into 92-124 slices. The browser downloads only the
  slices a page needs, so do not merge them into one file.
- Noto Serif KR, Noto Sans KR and Cormorant Garamond are variable fonts: one set of
  files covers all their weights.
- The `... Fallback` faces keep text from shifting while a font loads.
- `preload.ts` lists the Latin files fetched early.
