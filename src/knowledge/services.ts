import type { Capability } from "./vocabulary.js";

/**
 * The services the engine knows by name, in one list: dependencies/services.ts asks for access to those a
 * brief names, and gaps.ts does not take one for the payment or booking provider. A leaf module.
 */

export type ServiceCapability = Extract<Capability, "contact-form" | "newsletter" | "live-chat" | "analytics">;

/**
 * Services of each capability, as keywords over normalized text (see compileTerm in text.ts).
 * Names that are also ordinary words ("Crisp", "Drift", "Kit") are left out or need their context.
 */
export const SERVICES: Readonly<Record<ServiceCapability, readonly string[]>> = {
  "contact-form": ["formspree", "mailgun", "postmark", "sendgrid", "typeform", "jotform", "google forms", "netlify forms"],
  newsletter: [
    "mailchimp*",
    "mailerlite*",
    "brevo",
    "sendinblue",
    "buttondown",
    "klaviyo",
    "getresponse",
    "freshmail*",
    "activecampaign",
    "convertkit",
    "campaign monitor",
    "constant contact",
    "mailjet",
    "beehiiv",
    "substack",
    "salesmanago",
  ],
  "live-chat": [
    "intercom",
    "tawk",
    "tawk.to",
    "crisp chat",
    "crisp.chat",
    "chat crisp",
    "czat crisp",
    "via crisp",
    "przez crisp",
    "tidio",
    "smartsupp",
    "olark",
    "userlike",
    "freshchat",
  ],
  analytics: [
    "google analytics",
    "google analytics 4",
    "ga4",
    "google tag manager",
    "matomo",
    "piwik*",
    "plausible",
    "umami",
    "fathom",
    "adobe analytics",
    "mixpanel",
    "posthog",
    "hotjar",
    "microsoft clarity",
  ],
};

/**
 * Suites and messengers that serve several purposes: a feature that names one says which, an entry of
 * constraints.mustUse ("HubSpot") does not. SendGrid there is read as the e-mail delivery of the forms.
 */
export const SUITES: Readonly<Record<ServiceCapability, readonly string[]>> = {
  "contact-form": ["hubspot*", "salesforce", "pipedrive", "zoho", "livespace"],
  newsletter: ["hubspot*", "salesforce", "sendgrid"],
  "live-chat": ["hubspot*", "zendesk", "salesforce", "messenger*", "whatsapp*"],
  analytics: ["hubspot*"],
};
