import localFont from "next/font/local";

// Roami Design System fonts, served from files in this folder so the build never
// contacts Google Fonts. Both are variable fonts (latin subset), so one file
// covers every weight.
// Body uses the system-ui stack, so it needs no font file.
//
// Use the fonts through the CSS variables. next/font/local names each font after
// its constant ("playfair"), so a literal 'Playfair Display' will not match.
export const playfair = localFont({
  src: "./PlayfairDisplay-latin.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-playfair",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

export const firaCode = localFont({
  src: "./FiraCode-latin.woff2",
  weight: "400 500",
  style: "normal",
  variable: "--font-fira-code",
  display: "swap",
});
