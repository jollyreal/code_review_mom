import * as vscode from 'vscode';
import * as locales from './locales.json';

type LocaleData = {
    [lang: string]: {
        [key: string]: string;
    };
};

const translations = locales as LocaleData;

export class I18n {
    private static context: vscode.ExtensionContext;
    private static onLanguageChangedEmitter = new vscode.EventEmitter<void>();
    public static readonly onLanguageChanged = I18n.onLanguageChangedEmitter.event;

    public static init(context: vscode.ExtensionContext) {
        this.context = context;
    }

    public static get language(): 'en' | 'ja' {
        if (!this.context) return 'en';
        // default to 'en' if not set
        return this.context.globalState.get<'en' | 'ja'>('codeReviewMom.language', 'en');
    }

    public static toggleLanguage() {
        if (!this.context) return;
        const current = this.language;
        const nextLang = current === 'en' ? 'ja' : 'en';
        this.context.globalState.update('codeReviewMom.language', nextLang).then(() => {
            this.onLanguageChangedEmitter.fire();
        });
    }

    public static t(key: string): string {
        const lang = this.language;
        const dict = translations[lang];
        if (dict && dict[key]) {
            return dict[key];
        }
        // Fallback to en
        const enDict = translations['en'];
        if (enDict && enDict[key]) {
            return enDict[key];
        }
        return key;
    }
}
