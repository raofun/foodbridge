import { Check, Circle } from 'lucide-react';
import { PASSWORD_RULES } from '../utils/passwordPolicy.js';

// Live checklist of password requirements. The "passwords match" line is shown
// only when a confirmPassword value is passed (sign-in has no confirm field).
export default function PasswordRuleChecklist({ password, confirmPassword }) {
  const checks = [
    ...PASSWORD_RULES.map((rule) => ({ id: rule.id, label: rule.label, met: rule.test(password) })),
  ];
  if (confirmPassword !== undefined) {
    checks.push({ id: 'match', label: 'Passwords match', met: password.length > 0 && password === confirmPassword });
  }

  return (
    <ul className="password-rule-list" aria-label="Password requirements">
      {checks.map((check) => (
        <li key={check.id} className={`password-rule-item ${check.met ? 'met' : ''}`}>
          {check.met ? <Check size={11} aria-hidden="true" /> : <Circle size={9} aria-hidden="true" />}
          <span>{check.label}</span>
          <span className="sr-only">{check.met ? ' (met)' : ' (not met)'}</span>
        </li>
      ))}
    </ul>
  );
}
