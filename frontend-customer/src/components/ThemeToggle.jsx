import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export const ThemeToggle = ({ className = '', iconSize = 18 }) => {
    const { isDark, toggleTheme } = useTheme();

    return (
        <button
            type="button"
            onClick={toggleTheme}
            className={`relative rounded-full flex items-center justify-center transition-all cursor-pointer ${
                isDark 
                    ? 'text-amber-400 hover:text-amber-300 hover:bg-slate-800' 
                    : 'text-slate-600 hover:text-[#FF5A1F] hover:bg-slate-100'
            } ${className || 'w-8 h-8'}`}
            title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            aria-label="Toggle Theme"
        >
            {isDark ? (
                <Sun size={iconSize} className="stroke-[2.2] transition-transform duration-200 rotate-0 hover:rotate-45" />
            ) : (
                <Moon size={iconSize} className="stroke-[2.2] transition-transform duration-200 -rotate-12 hover:rotate-0" />
            )}
        </button>
    );
};

export const ThemeSettingCard = () => {
    const { isDark, toggleTheme } = useTheme();

    return (
        <div className="flex items-center justify-between p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-amber-950/40 text-amber-400' : 'bg-orange-50 text-[#FF5A1F]'}`}>
                    {isDark ? <Sun size={20} /> : <Moon size={20} />}
                </div>
                <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">Theme Preference</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isDark ? 'Dark theme is currently active' : 'Light theme is currently active'}
                    </p>
                </div>
            </div>
            <button
                type="button"
                onClick={toggleTheme}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
            >
                Switch to {isDark ? 'Light' : 'Dark'}
            </button>
        </div>
    );
};

export default ThemeToggle;
