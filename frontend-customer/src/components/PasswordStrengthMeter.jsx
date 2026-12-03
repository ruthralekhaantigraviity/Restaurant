export const evaluatePasswordStrength = (password = '') => {
    const p = String(password || '');
    const checks = {
        length: p.length >= 8,
        upper: /[A-Z]/.test(p),
        lower: /[a-z]/.test(p),
        number: /\d/.test(p),
        special: /[^A-Za-z0-9]/.test(p),
    };
    const passedCount = Object.values(checks).filter(Boolean).length;
    const isStrong = passedCount === 5;
    const strength = !p
        ? null
        : passedCount <= 2
            ? { label: 'Weak', color: 'text-red-600 dark:text-red-400', bar: 'bg-red-500 w-1/3' }
            : passedCount <= 4
                ? { label: 'Medium', color: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500 w-2/3' }
                : { label: 'Strong', color: 'text-emerald-600 dark:text-emerald-400', bar: 'bg-emerald-500 w-full' };
    return { checks, passedCount, isStrong, strength };
};

export const isStrongPassword = (password = '') => evaluatePasswordStrength(password).isStrong;

const PasswordStrengthMeter = ({ password = '', className = '' }) => {
    const p = String(password || '');
    if (!p) return null;

    const { checks, strength } = evaluatePasswordStrength(p);
    if (!strength) return null;

    return (
        <div className={`p-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 rounded-xl space-y-1.5 text-left ${className}`}>
            <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-slate-500 dark:text-slate-400">Password Strength</span>
                <span className={strength.color}>{strength.label}</span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-300 ${strength.bar}`} />
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-semibold">
                <span className={checks.length ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                    {checks.length ? '✓' : '○'} Min 8 characters
                </span>
                <span className={checks.upper ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                    {checks.upper ? '✓' : '○'} Uppercase (A-Z)
                </span>
                <span className={checks.lower ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                    {checks.lower ? '✓' : '○'} Lowercase (a-z)
                </span>
                <span className={checks.number ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                    {checks.number ? '✓' : '○'} Number (0-9)
                </span>
                <span className={`col-span-2 ${checks.special ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                    {checks.special ? '✓' : '○'} Special character (!@#$%^&*)
                </span>
            </div>
        </div>
    );
};

export default PasswordStrengthMeter;
