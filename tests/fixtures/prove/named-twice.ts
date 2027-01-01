/** Another `Shade` than the one in effects-refused.ts, which the dumps do not tell apart from it. */
export enum Shade {
  Light,
  Dark,
}

export const isDark = (shade: Shade): boolean => shade === Shade.Dark

export const bothDark = (): boolean => isDark(Shade.Dark)
