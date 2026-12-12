import { useState, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  User, 
  Mail, 
  Lock, 
  Eye, 
  EyeOff, 
  ArrowRight,
  AlertCircle,
  Loader2,
  Sparkles,
  UtensilsCrossed,
  Users,
  HeartHandshake
} from 'lucide-react';
import AuthDivider from '../components/AuthDivider.jsx';
import GoogleSignInButton from '../components/GoogleSignInButton.jsx';
import PasswordRuleChecklist from '../components/PasswordRuleChecklist.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../services/api.js';
import { PASSWORD_MIN_LENGTH, validatePassword } from '../utils/passwordPolicy.js';

const TERMS_REQUIRED_MESSAGE = 'Please accept the Terms of Service and Privacy Policy to create an account.';

const ROLES = [
  {
    id: 'donor',
    label: 'Donor',
    hint: 'Share surplus food from restaurants, kitchens, or groceries',
    icon: UtensilsCrossed,
  },
  {
    id: 'receiver',
    label: 'Receiver',
    hint: 'Request surplus meals for community shelters & families',
    icon: Users,
  },
  {
    id: 'volunteer',
    label: 'Volunteer',
    hint: 'Help transport and coordinate neighborhood pickups',
    icon: HeartHandshake,
  },
];

export default function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAuth();
  const returnTo = location.state?.from || '/';

  const [role, setRole] = useState('donor');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    acceptTerms: false,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const currentRoleInfo = useMemo(() => {
    return ROLES.find((r) => r.id === role) || ROLES[0];
  }, [role]);

  const finishGoogleSignIn = useCallback(async (credential) => {
    if (!form.acceptTerms) {
      setError(TERMS_REQUIRED_MESSAGE);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest('/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential, role, acceptTerms: true }),
      });
      signIn(result);
      navigate(returnTo, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }, [navigate, role, signIn, returnTo, form.acceptTerms]);

  async function submit(event) {
    event.preventDefault();

    const passwordError = validatePassword(form.password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!form.acceptTerms) {
      setError(TERMS_REQUIRED_MESSAGE);
      return;
    }

    setBusy(true);
    setError('');

    try {
      const result = await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          role,
          acceptTerms: true,
        }),
      });
      signIn(result);
      navigate(returnTo, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <motion.div
      className="auth-card-core"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      <div className="auth-title-row">
        <div>
          <h2 className="auth-main-title">Join FoodBridge</h2>
          <p className="auth-sub-desc">Redistribute good food to where it’s needed most</p>
        </div>
      </div>

      <nav className="auth-nav-pill-group" aria-label="Account navigation">
        <Link to="/login" state={location.state} className="auth-nav-pill-btn">
          <span style={{ position: 'relative', zIndex: 1 }}>Sign in</span>
        </Link>
        <span className="auth-nav-pill-btn active">
          <motion.div 
            layoutId="authNavPill" 
            className="auth-nav-pill-indicator" 
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          />
          <span style={{ position: 'relative', zIndex: 1 }}>Create account</span>
        </span>
      </nav>

      <div className="role-segmented-box">
        <div className="role-bar-header">
          <span>Choose Your Role</span>
          <span className="role-selected-badge">✦ {currentRoleInfo.label}</span>
        </div>
        <div className="role-bar-segmented" role="radiogroup" aria-label="Account role selector">
          {ROLES.map((item) => {
            const Icon = item.icon;
            const isSelected = role === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`role-bar-btn ${isSelected ? 'selected' : ''}`}
                onClick={() => setRole(item.id)}
                role="radio"
                aria-checked={isSelected}
              >
                {isSelected && (
                  <motion.div 
                    layoutId="roleSegmentIndicator" 
                    className="role-bar-indicator" 
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  />
                )}
                <Icon size={14} style={{ position: 'relative', zIndex: 1 }} />
                <span style={{ position: 'relative', zIndex: 1 }}>{item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="role-dynamic-hint">
          <Sparkles size={11} />
          <span>{currentRoleInfo.hint}</span>
        </div>
      </div>

      <form className="auth-form-wrap" onSubmit={submit}>
        <div className="form-grid-2col">
          <div className="auth-field-unit">
            <label className="auth-field-tag" htmlFor="reg-name">Full Name</label>
            <div className="auth-input-shell">
              <span className="auth-input-icon-glyph">
                <User size={14} />
              </span>
              <input
                id="reg-name"
                required
                maxLength={100}
                autoComplete="name"
                className="auth-dark-input"
                placeholder="e.g. Maya Lin"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
          </div>

          <div className="auth-field-unit">
            <label className="auth-field-tag" htmlFor="reg-email">Email Address</label>
            <div className="auth-input-shell">
              <span className="auth-input-icon-glyph">
                <Mail size={14} />
              </span>
              <input
                id="reg-email"
                required
                type="email"
                autoComplete="email"
                className="auth-dark-input"
                placeholder="name@example.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          </div>
        </div>

        <div className="form-grid-2col">
          <div className="auth-field-unit">
            <label className="auth-field-tag" htmlFor="reg-password">Password</label>
            <div className="auth-input-shell">
              <span className="auth-input-icon-glyph">
                <Lock size={14} />
              </span>
              <input
                id="reg-password"
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                className="auth-dark-input"
                placeholder={`Min ${PASSWORD_MIN_LENGTH} characters`}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowPassword((p) => !p)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="auth-field-unit">
            <label className="auth-field-tag" htmlFor="reg-confirm">Confirm Password</label>
            <div className="auth-input-shell">
              <span className="auth-input-icon-glyph">
                <Lock size={14} />
              </span>
              <input
                id="reg-confirm"
                required
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                className="auth-dark-input"
                placeholder="Re-enter password"
                value={form.confirmPassword}
                onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowConfirmPassword((p) => !p)}
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
              >
                {showConfirmPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
        </div>

        {form.password.length > 0 && (
          <PasswordRuleChecklist password={form.password} confirmPassword={form.confirmPassword} />
        )}

        <label className="auth-terms-check" htmlFor="reg-terms">
          <input
            id="reg-terms"
            type="checkbox"
            checked={form.acceptTerms}
            onChange={(e) => {
              setForm({ ...form, acceptTerms: e.target.checked });
              if (e.target.checked && error === TERMS_REQUIRED_MESSAGE) setError('');
            }}
          />
          <span>
            I agree to the FoodBridge <strong>Terms of Service</strong> and <strong>Privacy Policy</strong>.
          </span>
        </label>

        <AnimatePresence>
          {error && (
            <motion.div
              className="auth-dark-alert"
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
            >
              <AlertCircle size={14} />
              <span>{error}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="submit"
          className="auth-glow-submit-btn"
          disabled={busy}
        >
          {busy ? (
            <>
              <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
              <span>Creating account…</span>
            </>
          ) : (
            <>
              <span>Create Account</span>
              <ArrowRight size={15} />
            </>
          )}
        </button>
      </form>

      <AuthDivider />

      <div className="auth-google-wrapper">
        <GoogleSignInButton onCredential={finishGoogleSignIn} text="signup_with" />
      </div>
    </motion.div>
  );
}
