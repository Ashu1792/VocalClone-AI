// src/pages/Register.jsx
// Improved single-file registration page
// Existing backend/auth flow remains compatible.

import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { isValidEmail, getPasswordChecks } from '../utils/authValidation';
import ThemeToggle from '../components/ThemeToggle';

import {
  Mic,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  UserPlus,
  AlertCircle,
  Check,
  Circle,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';

/* =========================================================
   CONFIG
========================================================= */

// Backend/AuthContext still expects organization as 4th argument.
// Keep this until backend organization becomes optional.
const DEFAULT_ORG = 'GLA University';

const INITIAL_VALUES = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  acceptedTerms: false,
};

const FIELD_ORDER = [
  'name',
  'email',
  'password',
  'confirmPassword',
  'acceptedTerms',
];

/* =========================================================
   STYLES
========================================================= */

const inputClass =
  'w-full bg-white/5 dark:bg-dark-900/80 border rounded-xl ' +
  'py-3.5 text-sm text-slate-900 dark:text-white ' +
  'placeholder-slate-400 dark:placeholder-gray-500 ' +
  'focus:outline-none focus:ring-2 transition-all duration-200';

const inputState = (hasError) =>
  hasError
    ? 'border-red-400 dark:border-red-500/60 focus:ring-red-500/20 focus:border-red-400'
    : 'border-slate-300/80 dark:border-white/10 focus:ring-indigo-500/30 focus:border-indigo-500/50';

/* =========================================================
   API ERROR HANDLER
========================================================= */

function getApiErrorMessage(err) {
  if (!err?.response) {
    return 'Cannot reach the server. Check your connection and try again.';
  }

  const { status, data } = err.response;

  if (status === 409) {
    return 'An account with this email already exists.';
  }

  if (status === 429) {
    return 'Too many attempts. Please wait a moment and try again.';
  }

  if (status >= 500) {
    return 'Server error. Please try again later.';
  }

  if (Array.isArray(data?.detail)) {
    return data.detail
      .map((d) => d?.msg)
      .filter(Boolean)
      .join('. ');
  }

  if (typeof data?.detail === 'string') {
    return data.detail;
  }

  return 'Registration failed. Please check your details and try again.';
}

/* =========================================================
   VALIDATION
========================================================= */

function validate(values, pwChecks) {
  const errors = {};

  if (values.name.trim().length < 2) {
    errors.name = 'Enter your full name (at least 2 characters).';
  }

  if (!isValidEmail(values.email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!pwChecks.isValid) {
    errors.password =
      pwChecks.validationError || 'Choose a stronger password.';
  }

  if (values.password !== values.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  if (!values.acceptedTerms) {
    errors.acceptedTerms =
      'You must accept the terms to continue.';
  }

  return errors;
}

/* =========================================================
   FORM FIELD
========================================================= */

function FormField({
  id,
  label,
  icon: Icon,
  error,
  children,
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-semibold text-slate-700 dark:text-gray-300 mb-1.5"
      >
        {label}
      </label>

      <div className="relative">
        {Icon && (
          <Icon
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500 pointer-events-none"
            size={17}
            aria-hidden="true"
          />
        )}

        {children}
      </div>

      {error && (
        <p
          id={`${id}-error`}
          className="text-xs text-red-600 dark:text-red-400 mt-1.5"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/* =========================================================
   PASSWORD RULE
========================================================= */

function Rule({ ok, children }) {
  return (
    <li
      className={`flex items-center gap-1.5 ${
        ok
          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
          : 'text-slate-500 dark:text-gray-500'
      }`}
    >
      {ok ? (
        <Check size={12} aria-hidden="true" />
      ) : (
        <Circle size={9} aria-hidden="true" />
      )}

      <span>{children}</span>

      <span className="sr-only">
        {ok ? '(met)' : '(not met)'}
      </span>
    </li>
  );
}

/* =========================================================
   PASSWORD STRENGTH
========================================================= */

function PasswordStrength({ checks }) {
  return (
    <div className="mt-2.5 space-y-2">
      <div className="flex justify-between items-center text-xs">
        <span className="text-slate-500 dark:text-gray-400">
          Password strength
        </span>

        <span
          aria-live="polite"
          className="font-bold text-slate-700 dark:text-gray-300"
        >
          {checks.label}
        </span>
      </div>

      <div
        className="w-full h-1.5 bg-slate-200 dark:bg-dark-800 rounded-full overflow-hidden"
        role="progressbar"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={checks.score}
      >
        <div
          className={`h-full transition-all duration-300 ${checks.color}`}
          style={{ width: `${checks.score}%` }}
        />
      </div>

      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-gray-400">
        <Rule ok={checks.minLength}>
          8+ characters
        </Rule>

        <Rule ok={checks.hasUpper}>
          Uppercase letter
        </Rule>

        <Rule ok={checks.hasLower}>
          Lowercase letter
        </Rule>

        <Rule ok={checks.hasNumber}>
          Number
        </Rule>
      </ul>
    </div>
  );
}

/* =========================================================
   PASSWORD FIELD
========================================================= */

function PasswordField({
  id,
  label,
  value,
  onChange,
  onBlur,
  error,
  placeholder,
  showCapsLockWarning = false,
  children,
}) {
  const [visible, setVisible] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const trackCaps = (e) => {
    if (
      showCapsLockWarning &&
      e.getModifierState
    ) {
      setCapsLockOn(
        e.getModifierState('CapsLock')
      );
    }
  };

  return (
    <div>
      <FormField
        id={id}
        label={label}
        icon={Lock}
        error={error}
      >
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          onBlur={(e) => {
            setCapsLockOn(false);
            onBlur?.(e);
          }}
          onKeyDown={trackCaps}
          onKeyUp={trackCaps}
          placeholder={placeholder}
          autoComplete={
            id === 'register-password'
              ? 'new-password'
              : 'new-password'
          }
          aria-invalid={Boolean(error)}
          aria-describedby={
            error ? `${id}-error` : undefined
          }
          className={`${inputClass} ${inputState(
            error
          )} pl-10 pr-11`}
        />

        <button
          type="button"
          onClick={() =>
            setVisible((v) => !v)
          }
          aria-label={
            visible
              ? `Hide ${label.toLowerCase()}`
              : `Show ${label.toLowerCase()}`
          }
          aria-pressed={visible}
          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300 transition-colors"
        >
          {visible ? (
            <EyeOff
              size={17}
              aria-hidden="true"
            />
          ) : (
            <Eye
              size={17}
              aria-hidden="true"
            />
          )}
        </button>
      </FormField>

      {capsLockOn && (
        <p
          role="status"
          className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-medium"
        >
          Caps Lock is on
        </p>
      )}

      {children}
    </div>
  );
}

/* =========================================================
   MAIN REGISTER PAGE
========================================================= */

export default function Register() {
  const { register, user } = useAuth();
  const navigate = useNavigate();

  const [values, setValues] =
    useState(INITIAL_VALUES);

  const [touched, setTouched] =
    useState({});

  const [submitted, setSubmitted] =
    useState(false);

  const [loading, setLoading] =
    useState(false);

  const [formError, setFormError] =
    useState('');

  /* -------------------------------------------------------
     PASSWORD CHECKS
  ------------------------------------------------------- */

  const pwChecks = useMemo(
    () =>
      getPasswordChecks(
        values.password,
        values.email,
        values.name
      ),
    [
      values.password,
      values.email,
      values.name,
    ]
  );

  /* -------------------------------------------------------
     FORM ERRORS
  ------------------------------------------------------- */

  const errors = useMemo(
    () => validate(values, pwChecks),
    [values, pwChecks]
  );

  const showError = (field) =>
    touched[field] || submitted
      ? errors[field]
      : undefined;

  /* -------------------------------------------------------
     FIELD HANDLERS
  ------------------------------------------------------- */

  const setField = (field) => (e) => {
    const value =
      e.target.type === 'checkbox'
        ? e.target.checked
        : e.target.value;

    setValues((prev) => ({
      ...prev,
      [field]: value,
    }));

    // Clear server error when user changes input
    if (formError) {
      setFormError('');
    }
  };

  const markTouched = (field) => () => {
    setTouched((prev) => ({
      ...prev,
      [field]: true,
    }));
  };

  /* -------------------------------------------------------
     SUBMIT
  ------------------------------------------------------- */

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (loading) return;

    setSubmitted(true);
    setFormError('');

    const firstInvalid =
      FIELD_ORDER.find(
        (field) => errors[field]
      );

    if (firstInvalid) {
      document
        .getElementById(
          `register-${firstInvalid}`
        )
        ?.focus();

      return;
    }

    setLoading(true);

    try {
      const email =
        values.email.trim().toLowerCase();

      await register(
        values.name.trim(),
        email,
        values.password,
        DEFAULT_ORG
      );

      navigate('/dashboard');
    } catch (err) {
      setFormError(
        getApiErrorMessage(err)
      );
    } finally {
      setLoading(false);
    }
  };

  /* -------------------------------------------------------
     REDIRECT IF ALREADY LOGGED IN
  ------------------------------------------------------- */

  if (user) {
    return (
      <Navigate
        to="/"
        replace
      />
    );
  }

  /* -------------------------------------------------------
     FIELD STATES
  ------------------------------------------------------- */

  const nameError =
    showError('name');

  const emailError =
    showError('email');

  const passwordError =
    showError('password');

  const confirmPasswordError =
    showError('confirmPassword');

  const termsError =
    showError('acceptedTerms');

  const emailOk =
    isValidEmail(values.email);

  /* =======================================================
     UI
  ======================================================= */

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#f6f8fc] dark:bg-dark-950 transition-colors duration-300">
      
      {/* =================================================
          BACKGROUND EFFECTS
      ================================================= */}

      <div
        aria-hidden="true"
        className="absolute top-[-180px] right-[-120px] w-[420px] h-[420px] bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"
      />

      <div
        aria-hidden="true"
        className="absolute bottom-[-180px] left-[-120px] w-[420px] h-[420px] bg-cyan-400/10 rounded-full blur-3xl pointer-events-none"
      />

      <div
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-purple-500/[0.03] rounded-full blur-3xl pointer-events-none"
      />

      {/* =================================================
          THEME TOGGLE
      ================================================= */}

      <div className="absolute top-5 right-5 z-30">
        <ThemeToggle />
      </div>

      {/* =================================================
          MAIN
      ================================================= */}

      <main className="min-h-screen flex items-center justify-center px-4 py-8 sm:py-10 relative z-10">

        <div className="w-full max-w-[440px]">

          {/* =================================================
              BRAND
          ================================================= */}

          <header className="text-center mb-6">

            <div className="flex justify-center mb-4">
              <div className="w-[62px] h-[62px] rounded-[18px] bg-gradient-to-br from-indigo-600 via-blue-500 to-cyan-400 p-[1.5px] shadow-lg shadow-indigo-500/20">

                <div className="w-full h-full rounded-[17px] bg-white dark:bg-dark-900 flex items-center justify-center">

                  <Mic
                    size={29}
                    strokeWidth={2.2}
                    className="text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />

                </div>
              </div>
            </div>

            <h1 className="text-[30px] sm:text-[32px] font-extrabold tracking-tight text-slate-900 dark:text-white">
              VocalClone{' '}
              <span className="gradient-text">
                AI
              </span>
            </h1>

            <div className="flex items-center justify-center gap-2 mt-2">
              <span className="h-px w-8 bg-slate-300 dark:bg-white/10" />

              <span className="text-[11px] font-medium tracking-wide uppercase text-slate-400 dark:text-gray-500">
                Voice Cloning Platform
              </span>

              <span className="h-px w-8 bg-slate-300 dark:bg-white/10" />
            </div>

          </header>

          {/* =================================================
              REGISTRATION CARD
          ================================================= */}

          <section className="glass-panel rounded-[22px] p-6 sm:p-7 shadow-2xl shadow-slate-900/10 dark:shadow-black/30 border border-slate-200/70 dark:border-white/[0.07]">

            {/* CARD HEADER */}

            <div className="flex items-start justify-between gap-4 mb-6">

              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Create your account
                </h2>

                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  Start creating your personalized voice workspace.
                </p>
              </div>

              <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20">
                <ShieldCheck
                  size={13}
                  className="text-emerald-600 dark:text-emerald-400"
                />

                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Secure
                </span>
              </div>

            </div>

            {/* =================================================
                API / FORM ERROR
            ================================================= */}

            {formError && (
              <div
                role="alert"
                className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-3.5 rounded-xl text-sm flex items-start gap-2.5 mb-5"
              >
                <AlertCircle
                  size={17}
                  className="shrink-0 mt-0.5"
                  aria-hidden="true"
                />

                <span>
                  {formError}
                </span>
              </div>
            )}

            {/* =================================================
                FORM
            ================================================= */}

            <form
              onSubmit={handleSubmit}
              noValidate
              className="space-y-4"
            >

              {/* FULL NAME */}

              <FormField
                id="register-name"
                label="Full name"
                icon={User}
                error={nameError}
              >
                <input
                  id="register-name"
                  type="text"
                  value={values.name}
                  onChange={setField('name')}
                  onBlur={markTouched('name')}
                  placeholder="e.g. Ashu Pal"
                  autoComplete="name"
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={
                    nameError
                      ? 'register-name-error'
                      : undefined
                  }
                  className={`${inputClass} ${inputState(
                    nameError
                  )} pl-10 pr-4`}
                />
              </FormField>

              {/* EMAIL */}

              <FormField
                id="register-email"
                label="Email address"
                icon={Mail}
                error={emailError}
              >
                <input
                  id="register-email"
                  type="email"
                  value={values.email}
                  onChange={setField('email')}
                  onBlur={markTouched('email')}
                  placeholder="e.g. ashu@gla.ac.in"
                  autoComplete="email"
                  aria-invalid={Boolean(emailError)}
                  aria-describedby={
                    emailError
                      ? 'register-email-error'
                      : undefined
                  }
                  className={`${inputClass} ${inputState(
                    emailError
                  )} pl-10 pr-20`}
                />

                {touched.email &&
                  values.email && (
                    <span
                      className={`absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold px-2 py-1 rounded-md ${
                        emailOk
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                          : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                      }`}
                    >
                      {emailOk
                        ? 'VALID'
                        : 'CHECK'}
                    </span>
                  )}
              </FormField>

              {/* PASSWORD */}

              <PasswordField
                id="register-password"
                label="Password"
                value={values.password}
                onChange={setField('password')}
                onBlur={markTouched('password')}
                error={passwordError}
                placeholder="Create a strong password"
                showCapsLockWarning
              >
                {values.password && (
                  <PasswordStrength
                    checks={pwChecks}
                  />
                )}
              </PasswordField>

              {/* CONFIRM PASSWORD */}

              <PasswordField
                id="register-confirmPassword"
                label="Confirm password"
                value={values.confirmPassword}
                onChange={setField(
                  'confirmPassword'
                )}
                onBlur={markTouched(
                  'confirmPassword'
                )}
                error={confirmPasswordError}
                placeholder="Repeat your password"
              />

              {/* TERMS */}

              <div className="pt-1">

                <label className="flex items-start gap-3 text-xs text-slate-600 dark:text-gray-300 cursor-pointer select-none">

                  <input
                    id="register-acceptedTerms"
                    type="checkbox"
                    checked={
                      values.acceptedTerms
                    }
                    onChange={setField(
                      'acceptedTerms'
                    )}
                    onBlur={markTouched(
                      'acceptedTerms'
                    )}
                    aria-invalid={Boolean(
                      termsError
                    )}
                    aria-describedby={
                      termsError
                        ? 'register-acceptedTerms-error'
                        : undefined
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-white/20"
                  />

                  <span className="leading-5">
                    I will only clone voices I own
                    or have explicit permission to
                    use, and I agree to the
                    platform&apos;s terms of use.
                  </span>

                </label>

                {termsError && (
                  <p
                    id="register-acceptedTerms-error"
                    className="text-xs text-red-600 dark:text-red-400 mt-1.5"
                  >
                    {termsError}
                  </p>
                )}

              </div>

              {/* SUBMIT */}

              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="
                  w-full
                  bg-gradient-to-r
                  from-indigo-600
                  via-blue-600
                  to-cyan-500
                  hover:from-indigo-500
                  hover:via-blue-500
                  hover:to-cyan-400
                  text-white
                  py-3.5
                  rounded-xl
                  font-bold
                  text-sm
                  shadow-lg
                  shadow-indigo-500/20
                  transition-all
                  duration-200
                  flex
                  items-center
                  justify-center
                  gap-2
                  disabled:opacity-50
                  disabled:cursor-not-allowed
                  hover:-translate-y-[1px]
                  active:translate-y-0
                  mt-2
                  focus:outline-none
                  focus-visible:ring-2
                  focus-visible:ring-offset-2
                  focus-visible:ring-indigo-500
                "
              >

                {loading ? (
                  <>
                    <Loader2
                      className="animate-spin"
                      size={18}
                      aria-hidden="true"
                    />

                    Creating account...
                  </>
                ) : (
                  <>
                    <UserPlus
                      size={18}
                      aria-hidden="true"
                    />

                    Create account

                    <ArrowRight
                      size={16}
                      aria-hidden="true"
                    />
                  </>
                )}

              </button>

            </form>

            {/* =================================================
                LOGIN
            ================================================= */}

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-white/[0.06]">

              <p className="text-center text-xs text-slate-500 dark:text-gray-400">
                Already have an account?{' '}

                <Link
                  to="/login"
                  className="text-indigo-600 dark:text-primary-400 font-semibold hover:underline underline-offset-2 transition-colors"
                >
                  Sign in
                </Link>
              </p>

            </div>

          </section>

          {/* =================================================
              FOOTER
          ================================================= */}

          <p className="text-center text-[10px] text-slate-400 dark:text-gray-600 mt-5">
            © {new Date().getFullYear()} VocalClone AI
            · GLA University
          </p>

        </div>
      </main>
    </div>
  );
}