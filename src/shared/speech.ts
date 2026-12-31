/** Languages with a small model of their own (TinyASR). It hears one language at a time. For a mix, and for all others, there is Whisper. */
export const OWN = ['ar', 'en', 'fr'] as const
export type Own = typeof OWN[number]
export const isOwn = (code: string | undefined): code is Own => (OWN as readonly string[]).includes(code ?? '')
/** Stands in the text where somebody spoke and no words came out. */
export const MISSED = '[...]'
/** Can this language be dictated now? */
export const canHear = (voice: { hearing: string; own?: Partial<Record<Own, string>> }, code: string): boolean => voice.hearing === 'ready' || (isOwn(code) && voice.own?.[code] === 'ready')

/** Languages that dictation can be fixed to. Without one, the model guesses, and with a short sentence it may guess wrong. */
export const SPOKEN: [code: string, name: string][] = [['ar', '\u0627\u0644\u0639\u0631\u0628\u064a\u0629'], ['de', 'Deutsch'], ['en', 'English'], ['es', 'Espa\u00f1ol'], ['fr', 'Fran\u00e7ais'], ['hi', '\u0939\u093f\u0928\u094d\u0926\u0940'], ['id', 'Bahasa Indonesia'], ['it', 'Italiano'], ['pt', 'Portugu\u00eas'], ['ru', '\u0420\u0443\u0441\u0441\u043a\u0438\u0439'], ['tr', 'T\u00fcrk\u00e7e'], ['ur', '\u0627\u0631\u062f\u0648'], ['zh', '\u4e2d\u6587']]
