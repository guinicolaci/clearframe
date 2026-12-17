import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { ptBR } from "./pt-BR";
import { en } from "./en";

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    "pt-BR": { translation: ptBR },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
