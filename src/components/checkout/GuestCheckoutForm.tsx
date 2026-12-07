"use client";

import React from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

// Inline guest checkout form & validation --antigravity

export interface GuestCheckoutFormValues {
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  company: string;
  address1: string;
  address2: string;
  city: string;
  country: string;
  postalCode: string;
  deliveryNotes: string;
  marketingOptIn: boolean;
}

export type GuestCheckoutFormErrors = Partial<Record<keyof GuestCheckoutFormValues, string>>;

export const DEFAULT_GUEST_FORM_VALUES: GuestCheckoutFormValues = {
  email: "",
  phone: "",
  firstName: "",
  lastName: "",
  company: "",
  address1: "",
  address2: "",
  city: "",
  country: "United Kingdom",
  postalCode: "",
  deliveryNotes: "",
  marketingOptIn: false,
};

export const SHIPPING_COUNTRIES: readonly string[] = [
  "United Kingdom",
  "Ireland",
  "United States",
  "Canada",
  "United Arab Emirates",
  "Saudi Arabia",
  "Qatar",
  "Kuwait",
  "Bahrain",
  "Oman",
  "France",
  "Germany",
  "Netherlands",
  "Belgium",
  "Spain",
  "Italy",
  "Sweden",
  "Norway",
  "Denmark",
  "Switzerland",
  "Australia",
  "New Zealand",
  "Malaysia",
  "Singapore",
  "Turkey",
  "Other International",
] as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_CHARS = /^[+\d\s()-]+$/;
const UK_POSTCODE_REGEX = /^([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}|GIR\s?0AA)$/i;

export function isUkCountry(country?: string | null): boolean {
  const normalized = String(country || "").toLowerCase().trim();
  return [
    "uk",
    "united kingdom",
    "gb",
    "great britain",
    "england",
    "scotland",
    "wales",
    "northern ireland",
  ].includes(normalized);
}

export function validateGuestForm(values: GuestCheckoutFormValues): {
  valid: boolean;
  errors: GuestCheckoutFormErrors;
  firstError: string | null;
} {
  const errors: GuestCheckoutFormErrors = {};

  const email = (values.email || "").trim();
  if (!email) {
    errors.email = "Email address is required.";
  } else if (!EMAIL_REGEX.test(email)) {
    errors.email = "Please enter a valid email address.";
  }

  const phone = (values.phone || "").trim();
  const phoneDigits = phone.replace(/\D/g, "");
  if (!phone) {
    errors.phone = "Phone number is required for courier delivery.";
  } else if (!PHONE_ALLOWED_CHARS.test(phone) || phoneDigits.length < 8 || phoneDigits.length > 16) {
    errors.phone = "Please enter a valid phone number (8–16 digits).";
  }

  const firstName = (values.firstName || "").trim();
  if (!firstName) {
    errors.firstName = "First name is required.";
  } else if (firstName.length < 2) {
    errors.firstName = "First name must be at least 2 characters.";
  }

  const lastName = (values.lastName || "").trim();
  if (!lastName) {
    errors.lastName = "Last name is required.";
  }

  const company = (values.company || "").trim();
  if (company.length > 100) {
    errors.company = "Company name must be 100 characters or fewer.";
  }

  const address1 = (values.address1 || "").trim();
  if (!address1) {
    errors.address1 = "Street address is required.";
  } else if (address1.length < 4) {
    errors.address1 = "Please enter your house/flat number and street name.";
  }

  const city = (values.city || "").trim();
  if (!city) {
    errors.city = "City is required.";
  } else if (city.length < 2) {
    errors.city = "City must be at least 2 characters.";
  }

  const country = (values.country || "").trim();
  if (!country) {
    errors.country = "Please select a destination country.";
  }

  const postalCode = (values.postalCode || "").trim();
  if (!postalCode) {
    errors.postalCode = isUkCountry(country)
      ? "UK postcode is required."
      : "Postal / ZIP code is required.";
  } else if (isUkCountry(country) && !UK_POSTCODE_REGEX.test(postalCode)) {
    errors.postalCode = "Please enter a valid UK postcode (e.g. E1 6RF).";
  }

  const deliveryNotes = values.deliveryNotes || "";
  if (deliveryNotes.length > 250) {
    errors.deliveryNotes = "Delivery notes must be 250 characters or fewer.";
  }

  const errorKeys = Object.keys(errors) as (keyof GuestCheckoutFormValues)[];
  return {
    valid: errorKeys.length === 0,
    errors,
    firstError: errorKeys.length > 0 ? errors[errorKeys[0]] || null : null,
  };
}

interface GuestCheckoutFormProps {
  values: GuestCheckoutFormValues;
  errors?: GuestCheckoutFormErrors;
  onChange: (nextValues: GuestCheckoutFormValues) => void;
  onClearFieldError?: (field: keyof GuestCheckoutFormValues) => void;
  disabled?: boolean;
}

export default function GuestCheckoutForm({
  values,
  errors = {},
  onChange,
  onClearFieldError,
  disabled = false,
}: GuestCheckoutFormProps) {
  const handleFieldChange = <K extends keyof GuestCheckoutFormValues>(
    field: K,
    value: GuestCheckoutFormValues[K]
  ) => {
    onChange({
      ...values,
      [field]: value,
    });
    if (onClearFieldError && errors[field]) {
      onClearFieldError(field);
    }
  };

  const inputBase =
    "no-focus-ring w-full h-11 px-3.5 rounded-lg border bg-white text-sm text-[#0a0808] placeholder:text-stone-400 transition-colors focus:outline-none disabled:bg-stone-50 disabled:text-stone-400";

  const getInputClass = (field: keyof GuestCheckoutFormValues) =>
    `${inputBase} ${
      errors[field]
        ? "border-red-400 focus:border-red-500"
        : "border-stone-200 hover:border-stone-300 focus:border-[#0a0808]"
    }`;

  const labelClass =
    "block text-[11px] font-medium uppercase tracking-[0.08em] text-stone-600 mb-1.5";

  const ukSelected = isUkCountry(values.country);
  const notesLength = (values.deliveryNotes || "").length;

  return (
    <div className="space-y-8 font-sans">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pb-5 border-b border-stone-200">
        <div>
          <h2 className="font-serif text-xl sm:text-2xl font-normal text-[#0a0808] tracking-tight">
            Guest Checkout
          </h2>
          <p className="text-xs text-stone-500 mt-1">
            No account required. Your Order ID and updates will be sent to your email.
          </p>
        </div>
        <p className="text-xs text-stone-500 shrink-0">
          Already have an account?{" "}
          <Link
            href="/account/login?callbackUrl=/checkout"
            className="text-[#0a0808] font-medium underline underline-offset-4 decoration-stone-300 hover:decoration-[#b08a78] hover:text-[#b08a78] transition-colors"
          >
            Sign in
          </Link>
        </p>
      </div>

      {/* Section 1 — Contact Details */}
      <section aria-labelledby="guest-contact-heading" className="space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-stone-300 text-[11px] font-medium text-[#0a0808]">
            1
          </span>
          <h3
            id="guest-contact-heading"
            className="text-xs font-semibold uppercase tracking-[0.12em] text-[#0a0808]"
          >
            Contact Details
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="guest-email" className={labelClass}>
              Email Address <span className="text-[#b08a78]">*</span>
            </label>
            <input
              id="guest-email"
              name="email"
              type="email"
              autoComplete="email"
              disabled={disabled}
              value={values.email}
              onChange={(e) => handleFieldChange("email", e.target.value)}
              placeholder="name@example.co.uk"
              aria-invalid={Boolean(errors.email)}
              className={getInputClass("email")}
            />
            {errors.email ? (
              <p className="text-xs text-red-600 mt-1.5">{errors.email}</p>
            ) : (
              <p className="text-[11px] text-stone-400 mt-1">
                Order confirmation, invoice, and tracking updates
              </p>
            )}
          </div>

          <div>
            <label htmlFor="guest-phone" className={labelClass}>
              Phone Number <span className="text-[#b08a78]">*</span>
            </label>
            <input
              id="guest-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              disabled={disabled}
              value={values.phone}
              onChange={(e) => handleFieldChange("phone", e.target.value)}
              placeholder="+44 7700 900123"
              aria-invalid={Boolean(errors.phone)}
              className={getInputClass("phone")}
            />
            {errors.phone ? (
              <p className="text-xs text-red-600 mt-1.5">{errors.phone}</p>
            ) : (
              <p className="text-[11px] text-stone-400 mt-1">
                Used only by the courier for delivery coordination
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Section 2 — Delivery Address */}
      <section aria-labelledby="guest-address-heading" className="space-y-4 pt-6 border-t border-stone-200">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-stone-300 text-[11px] font-medium text-[#0a0808]">
            2
          </span>
          <h3
            id="guest-address-heading"
            className="text-xs font-semibold uppercase tracking-[0.12em] text-[#0a0808]"
          >
            Delivery Address
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="guest-first-name" className={labelClass}>
              First Name <span className="text-[#b08a78]">*</span>
            </label>
            <input
              id="guest-first-name"
              name="firstName"
              type="text"
              autoComplete="given-name"
              disabled={disabled}
              value={values.firstName}
              onChange={(e) => handleFieldChange("firstName", e.target.value)}
              placeholder="Amina"
              aria-invalid={Boolean(errors.firstName)}
              className={getInputClass("firstName")}
            />
            {errors.firstName && (
              <p className="text-xs text-red-600 mt-1.5">{errors.firstName}</p>
            )}
          </div>

          <div>
            <label htmlFor="guest-last-name" className={labelClass}>
              Last Name <span className="text-[#b08a78]">*</span>
            </label>
            <input
              id="guest-last-name"
              name="lastName"
              type="text"
              autoComplete="family-name"
              disabled={disabled}
              value={values.lastName}
              onChange={(e) => handleFieldChange("lastName", e.target.value)}
              placeholder="Rahman"
              aria-invalid={Boolean(errors.lastName)}
              className={getInputClass("lastName")}
            />
            {errors.lastName && (
              <p className="text-xs text-red-600 mt-1.5">{errors.lastName}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="guest-company" className={labelClass}>
            Company <span className="text-stone-400 normal-case tracking-normal">(Optional)</span>
          </label>
          <input
            id="guest-company"
            name="company"
            type="text"
            autoComplete="organization"
            maxLength={100}
            disabled={disabled}
            value={values.company}
            onChange={(e) => handleFieldChange("company", e.target.value)}
            placeholder="Workplace or building name"
            aria-invalid={Boolean(errors.company)}
            className={getInputClass("company")}
          />
          {errors.company && (
            <p className="text-xs text-red-600 mt-1.5">{errors.company}</p>
          )}
        </div>

        <div>
          <label htmlFor="guest-address1" className={labelClass}>
            Address Line 1 <span className="text-[#b08a78]">*</span>
          </label>
          <input
            id="guest-address1"
            name="address1"
            type="text"
            autoComplete="address-line1"
            disabled={disabled}
            value={values.address1}
            onChange={(e) => handleFieldChange("address1", e.target.value)}
            placeholder="House / flat number and street"
            aria-invalid={Boolean(errors.address1)}
            className={getInputClass("address1")}
          />
          {errors.address1 && (
            <p className="text-xs text-red-600 mt-1.5">{errors.address1}</p>
          )}
        </div>

        <div>
          <label htmlFor="guest-address2" className={labelClass}>
            Address Line 2{" "}
            <span className="text-stone-400 normal-case tracking-normal">(Optional)</span>
          </label>
          <input
            id="guest-address2"
            name="address2"
            type="text"
            autoComplete="address-line2"
            disabled={disabled}
            value={values.address2}
            onChange={(e) => handleFieldChange("address2", e.target.value)}
            placeholder="Apartment, suite, floor"
            className={getInputClass("address2")}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="guest-city" className={labelClass}>
              City / Town <span className="text-[#b08a78]">*</span>
            </label>
            <input
              id="guest-city"
              name="city"
              type="text"
              autoComplete="address-level2"
              disabled={disabled}
              value={values.city}
              onChange={(e) => handleFieldChange("city", e.target.value)}
              placeholder="London"
              aria-invalid={Boolean(errors.city)}
              className={getInputClass("city")}
            />
            {errors.city && (
              <p className="text-xs text-red-600 mt-1.5">{errors.city}</p>
            )}
          </div>

          <div>
            <label htmlFor="guest-country" className={labelClass}>
              Country <span className="text-[#b08a78]">*</span>
            </label>
            <div className="relative">
              <select
                id="guest-country"
                name="country"
                autoComplete="country-name"
                disabled={disabled}
                value={values.country || "United Kingdom"}
                onChange={(e) => handleFieldChange("country", e.target.value)}
                aria-invalid={Boolean(errors.country)}
                className={`${getInputClass("country")} appearance-none pr-9 cursor-pointer`}
              >
                {SHIPPING_COUNTRIES.map((countryName) => (
                  <option key={countryName} value={countryName}>
                    {countryName}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={15}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-stone-500"
              />
            </div>
            {errors.country && (
              <p className="text-xs text-red-600 mt-1.5">{errors.country}</p>
            )}
          </div>

          <div>
            <label htmlFor="guest-postal-code" className={labelClass}>
              {ukSelected ? "Postcode" : "Postal / ZIP Code"}{" "}
              <span className="text-[#b08a78]">*</span>
            </label>
            <input
              id="guest-postal-code"
              name="postalCode"
              type="text"
              autoComplete="postal-code"
              disabled={disabled}
              value={values.postalCode}
              onChange={(e) =>
                handleFieldChange(
                  "postalCode",
                  ukSelected ? e.target.value.toUpperCase() : e.target.value
                )
              }
              placeholder={ukSelected ? "E1 6RF" : "Postal code"}
              aria-invalid={Boolean(errors.postalCode)}
              className={getInputClass("postalCode")}
            />
            {errors.postalCode && (
              <p className="text-xs text-red-600 mt-1.5">{errors.postalCode}</p>
            )}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="guest-delivery-notes" className="text-[11px] font-medium uppercase tracking-[0.08em] text-stone-600">
              Delivery Notes{" "}
              <span className="text-stone-400 normal-case tracking-normal">(Optional)</span>
            </label>
            <span className="text-[11px] text-stone-400">{notesLength}/250</span>
          </div>
          <textarea
            id="guest-delivery-notes"
            name="deliveryNotes"
            rows={2}
            maxLength={250}
            disabled={disabled}
            value={values.deliveryNotes}
            onChange={(e) => handleFieldChange("deliveryNotes", e.target.value)}
            placeholder="Safe place instructions, gate code, or courier notes"
            aria-invalid={Boolean(errors.deliveryNotes)}
            className={`no-focus-ring w-full px-3.5 py-2.5 rounded-lg border bg-white text-sm text-[#0a0808] placeholder:text-stone-400 transition-colors resize-none focus:outline-none disabled:bg-stone-50 disabled:text-stone-400 ${
              errors.deliveryNotes
                ? "border-red-400 focus:border-red-500"
                : "border-stone-200 hover:border-stone-300 focus:border-[#0a0808]"
            }`}
          />
          {errors.deliveryNotes && (
            <p className="text-xs text-red-600 mt-1.5">{errors.deliveryNotes}</p>
          )}
        </div>
      </section>

      {/* UK GDPR Marketing Opt-In (Unchecked by default) */}
      <div className="pt-5 border-t border-stone-200">
        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            id="guest-marketing-opt-in"
            name="marketingOptIn"
            type="checkbox"
            disabled={disabled}
            checked={Boolean(values.marketingOptIn)}
            onChange={(e) => handleFieldChange("marketingOptIn", e.target.checked)}
            className="no-focus-ring mt-0.5 h-4 w-4 rounded border-stone-300 accent-[#0a0808] cursor-pointer shrink-0"
          />
          <span className="text-xs text-stone-600 leading-relaxed">
            Email me exclusive offers and new collection updates from Gazaarabia
          </span>
        </label>
      </div>
    </div>
  );
}
