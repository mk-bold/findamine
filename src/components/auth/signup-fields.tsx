"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { AUTH_INPUT_CLASS } from "@/app/login/auth-shell";
import { asksFullName, DISPLAY_NAME_MAX, FULL_NAME_MAX } from "@/lib/utils/registration";
import { PRIVACY_PATH, TERMS_PATH } from "@/lib/constants/legal";

/**
 * The questions every new account answers: names, who the person is, the age
 * confirmation and the agreement. Shared by the email sign-up form and the
 * "Finish setting up your account" step, so both ask the same things.
 */
export function useSignupDetails(initial: { displayName?: string; fullName?: string } = {}) {
  const [displayName, setDisplayName] = useState(initial.displayName ?? "");
  const [fullName, setFullName] = useState(initial.fullName ?? "");
  const [role, setRoleValue] = useState("adult");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  // The clickwrap (decision D2): unticked until the person ticks it.
  const [termsAccepted, setTermsAccepted] = useState(false);

  /** A different answer needs its own age confirmation. */
  function setRole(value: string) {
    setRoleValue(value);
    setAgeConfirmed(false);
  }

  return {
    displayName,
    setDisplayName,
    fullName,
    setFullName,
    role,
    setRole,
    ageConfirmed,
    setAgeConfirmed,
    termsAccepted,
    setTermsAccepted,
    /** Both boxes are ticked. */
    confirmed: ageConfirmed && termsAccepted,
    // Everyone who signs up confirms their age range: teens 13+, everyone else
    // (adults, parents, teachers) 18+. No date of birth is asked for (App Store
    // guideline 5.1.1(v)). Full name is asked of adult roles only. The server
    // records the adult confirmation and requires it for parent, teacher and
    // creator roles.
    payload: {
      display_name: displayName,
      full_name: asksFullName(role) ? fullName : undefined,
      role,
      age_confirmed: ageConfirmed,
      adult_confirmed: role !== "teen" && ageConfirmed,
      accept_terms: termsAccepted,
    },
  };
}

interface FieldsProps {
  details: ReturnType<typeof useSignupDetails>;
}

/** Player name, and the full name for adult roles. */
export function SignupNameFields({ details }: FieldsProps) {
  return (
    <>
      <div>
        <label htmlFor="displayName" className="block text-sm font-medium text-gray-700 mb-1">
          Player name
        </label>
        <input
          id="displayName"
          type="text"
          required
          value={details.displayName}
          onChange={(e) => details.setDisplayName(e.target.value)}
          autoComplete="nickname"
          maxLength={DISPLAY_NAME_MAX}
          aria-describedby="displayNameHelp"
          className={AUTH_INPUT_CLASS}
        />
        <p id="displayNameHelp" className="mt-1 text-xs text-gray-500">
          Shown to other players in Findamine.
        </p>
      </div>

      {asksFullName(details.role) && (
        <div>
          <label htmlFor="fullName" className="block text-sm font-medium text-gray-700 mb-1">
            Full name
          </label>
          <input
            id="fullName"
            type="text"
            required
            autoComplete="name"
            maxLength={FULL_NAME_MAX}
            value={details.fullName}
            onChange={(e) => details.setFullName(e.target.value)}
            aria-describedby="fullNameHelp"
            className={AUTH_INPUT_CLASS}
          />
          <p id="fullNameHelp" className="mt-1 text-xs text-gray-500">
            Your first and last name.
          </p>
        </div>
      )}
    </>
  );
}

/** Who the person is, their age confirmation and the agreement box. */
export function SignupRoleFields({ details }: FieldsProps) {
  return (
    <>
      <div>
        <label htmlFor="role" className="block text-sm font-medium text-gray-700 mb-1">
          I am a...
        </label>
        {/* appearance-none so the select matches the inputs' height and
            text inset on every browser; the chevron replaces the native one. */}
        <div className="relative">
          <select
            id="role"
            value={details.role}
            onChange={(e) => details.setRole(e.target.value)}
            className={`${AUTH_INPUT_CLASS} appearance-none pr-10`}
          >
            <option value="adult">College student / adult player (18+)</option>
            <option value="teen">Teen player (13-17)</option>
            <option value="teacher">Teacher / instructor</option>
            <option value="parent">Parent</option>
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500"
          />
        </div>
      </div>

      <label htmlFor="ageConfirm" className="flex items-start gap-2.5 text-sm text-gray-700">
        <input
          id="ageConfirm"
          type="checkbox"
          required
          checked={details.ageConfirmed}
          onChange={(e) => details.setAgeConfirmed(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-brand focus:ring-brand/30"
        />
        <span>
          {details.role === "teen" ? "I confirm I am 13 or older." : "I confirm I am 18 or older."}
        </span>
      </label>

      {details.role === "teen" && (
        <div className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-xs text-amber-800">
          <strong>Under 13?</strong> You can&apos;t create an account here yourself.
          Please ask a parent or teacher for help.
        </div>
      )}

      <div>
        <label htmlFor="acceptTerms" className="flex items-start gap-2.5 text-sm text-gray-700">
          <input
            id="acceptTerms"
            type="checkbox"
            required
            checked={details.termsAccepted}
            onChange={(e) => details.setTermsAccepted(e.target.checked)}
            aria-describedby={details.role === "teen" ? "acceptTermsHelp" : undefined}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-brand focus:ring-brand/30"
          />
          <span>
            I agree to the{" "}
            <Link href={TERMS_PATH} className="text-brand hover:underline font-medium">Terms of Use</Link>
            {" "}and the{" "}
            <Link href={PRIVACY_PATH} className="text-brand hover:underline font-medium">Privacy Policy</Link>.
          </span>
        </label>
        {details.role === "teen" && (
          <p id="acceptTermsHelp" className="mt-1 pl-6.5 text-xs text-gray-500">
            If you are under 18, read these terms with a parent or guardian.
          </p>
        )}
      </div>
    </>
  );
}
