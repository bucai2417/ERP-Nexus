import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { en, zh } from './messages';
import { enWorkbench, zhWorkbench } from './workbench';

export type Locale = 'zh-CN' | 'en-US';

const STORAGE_KEY = 'nx_locale';

const allZh = { ...zh, ...zhWorkbench };
const allEn = { ...en, ...enWorkbench };

const DICTS: Record<Locale, Record<string, string>> = { 'zh-CN': allZh, 'en-US': allEn };

export type TranslateParams = Record<string, string | number>;

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, params?: TranslateParams) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  setLocale: () => undefined,
  t: (key) => key,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'en-US' ? 'en-US' : 'zh-CN';
  });
  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    localStorage.setItem(STORAGE_KEY, next);
  }, []);
  const t = useCallback(
    (key: string, params?: TranslateParams) => {
      const template = DICTS[locale][key] ?? allZh[key] ?? key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (match, name: string) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
    [locale],
  );
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
