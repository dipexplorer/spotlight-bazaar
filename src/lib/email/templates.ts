const BRAND_SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://spotlightbazaar.in").replace(/\/$/, "");

interface BaseLayoutParams {
  preheader: string;
  badge: string;
  heading: string;
  intro: string;
  ctaLabel: string;
  ctaUrl: string;
  footnote: string;
  recipientEmail: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderBrandedShell({
  preheader,
  badge,
  heading,
  intro,
  ctaLabel,
  ctaUrl,
  footnote,
  recipientEmail,
}: BaseLayoutParams): string {
  const safeUrl = escapeHtml(ctaUrl);
  const safeEmail = escapeHtml(recipientEmail);
  const safeLogoUrl = escapeHtml(`${BRAND_SITE_URL}/mascot-avatar.png`);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#09090b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f4f4f5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#09090b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#111114;border:1px solid #27272a;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 20px;border-bottom:1px solid #1f1f24;background:linear-gradient(180deg,#18181d 0%,#111114 100%);">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;padding-right:12px;">
                    <img src="${safeLogoUrl}" width="40" height="40" alt="Spotlight Bazaar" style="display:block;border-radius:10px;border:1px solid #27272a;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:16px;font-weight:700;color:#ffffff;letter-spacing:-0.01em;">Spotlight Bazaar</div>
                    <div style="font-size:12px;color:#a1a1aa;margin-top:2px;">India&rsquo;s 3D Business Map</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px;">
              <div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);color:#fbbf24;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
                ${escapeHtml(badge)}
              </div>

              <h1 style="margin:16px 0 10px;font-size:22px;line-height:1.3;font-weight:700;color:#ffffff;">
                ${escapeHtml(heading)}
              </h1>

              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#d4d4d8;">
                ${escapeHtml(intro)}
              </p>

              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                <tr>
                  <td style="border-radius:12px;background-color:#f59e0b;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:700;color:#09090b;text-decoration:none;border-radius:12px;">
                      ${escapeHtml(ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 12px;font-size:12px;line-height:1.6;color:#a1a1aa;">
                ${escapeHtml(footnote)}
              </p>

              <div style="padding:12px;border-radius:10px;background-color:#09090b;border:1px solid #27272a;word-break:break-all;font-size:11px;line-height:1.5;color:#a1a1aa;">
                Button not working? Copy and paste this link:<br />
                <a href="${safeUrl}" style="color:#fbbf24;text-decoration:none;">${safeUrl}</a>
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding:18px 28px;border-top:1px solid #1f1f24;background-color:#0c0c0f;font-size:11px;line-height:1.6;color:#71717a;">
              Sent to <span style="color:#a1a1aa;">${safeEmail}</span> by Spotlight Bazaar &bull; Built by Nerqiva Studio<br />
              If you didn&rsquo;t request this email, you can safely ignore it.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildMagicLinkEmail(params: { actionUrl: string; recipientEmail: string }) {
  const subject = "Your Spotlight Bazaar sign-in link";
  const html = renderBrandedShell({
    preheader: "One-tap sign-in link for your Spotlight Bazaar Owner Studio.",
    badge: "One-Tap Sign In",
    heading: "Sign in to your Owner Studio",
    intro: "Click the button below to securely sign in to your Spotlight Bazaar dashboard and manage your 3D storefront.",
    ctaLabel: "Sign In to Dashboard",
    ctaUrl: params.actionUrl,
    footnote: "This sign-in link expires shortly and can only be used once.",
    recipientEmail: params.recipientEmail,
  });
  const text = `Sign in to Spotlight Bazaar\n\nOpen this link to sign in to your Owner Studio:\n${params.actionUrl}\n\nIf you didn't request this, you can safely ignore this email.`;
  return { subject, html, text };
}

export function buildPasswordResetEmail(params: { actionUrl: string; recipientEmail: string }) {
  const subject = "Reset your Spotlight Bazaar password";
  const html = renderBrandedShell({
    preheader: "Reset the password for your Spotlight Bazaar owner account.",
    badge: "Password Reset",
    heading: "Reset your password",
    intro: "We received a request to reset the password for your Spotlight Bazaar account. Click below to choose a new password.",
    ctaLabel: "Set New Password",
    ctaUrl: params.actionUrl,
    footnote: "For your security, this password reset link expires shortly and works only once.",
    recipientEmail: params.recipientEmail,
  });
  const text = `Reset your Spotlight Bazaar password\n\nOpen this link to set a new password:\n${params.actionUrl}\n\nIf you didn't request a password reset, you can safely ignore this email.`;
  return { subject, html, text };
}

export function buildSignupConfirmEmail(params: { actionUrl: string; recipientEmail: string }) {
  const subject = "Verify your email for Spotlight Bazaar";
  const html = renderBrandedShell({
    preheader: "Confirm your email address to activate your Spotlight Bazaar owner account.",
    badge: "Verify Account",
    heading: "Welcome to Spotlight Bazaar",
    intro: "Confirm your email address to activate your Owner Studio, customize your 3D building, and manage your storefront on India's business map.",
    ctaLabel: "Verify & Open Studio",
    ctaUrl: params.actionUrl,
    footnote: "Once verified, you'll be signed in automatically.",
    recipientEmail: params.recipientEmail,
  });
  const text = `Welcome to Spotlight Bazaar!\n\nVerify your email by opening this link:\n${params.actionUrl}\n\nIf you didn't create an account, you can safely ignore this email.`;
  return { subject, html, text };
}

export function buildWelcomeShopEmail(params: {
  businessName: string;
  city: string;
  storefrontUrl: string;
  dashboardUrl: string;
  recipientEmail: string;
}) {
  const subject = `${params.businessName} is now on Spotlight Bazaar`;
  const html = renderBrandedShell({
    preheader: `Your 3D plot for ${params.businessName} (${params.city}) is ready.`,
    badge: "Plot Claimed",
    heading: `${params.businessName} is live!`,
    intro: `Your storefront in ${params.city} is now pinned on Spotlight Bazaar. Open your Owner Studio anytime to customize your 3D building, deals, and WhatsApp CTA.`,
    ctaLabel: "Open Owner Studio",
    ctaUrl: params.dashboardUrl,
    footnote: `Public storefront link: ${params.storefrontUrl}`,
    recipientEmail: params.recipientEmail,
  });
  const text = `${params.businessName} is live on Spotlight Bazaar (${params.city})!\n\nOpen Owner Studio: ${params.dashboardUrl}\nView Public Storefront: ${params.storefrontUrl}`;
  return { subject, html, text };
}
