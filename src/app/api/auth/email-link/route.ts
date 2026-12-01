import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { isGmailConfigured, sendEmail } from "@/lib/email/mailer";
import {
  buildMagicLinkEmail,
  buildPasswordResetEmail,
  buildSignupConfirmEmail,
} from "@/lib/email/templates";

type AuthLinkType = "magiclink" | "recovery" | "signup";

interface EmailLinkRequestBody {
  type?: AuthLinkType;
  email?: string;
  password?: string;
  redirectNext?: string;
}

function resolveOrigin(req: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/$/, "");
  const headerHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const headerProto = req.headers.get("x-forwarded-proto") || "https";
  if (headerHost) {
    return `${headerProto}://${headerHost}`.replace(/\/$/, "");
  }
  return configured || "https://spotlightbazaar.in";
}

function sanitizeNext(nextRaw?: string): string {
  if (typeof nextRaw === "string" && nextRaw.startsWith("/") && !nextRaw.startsWith("//")) {
    return nextRaw;
  }
  return "/dashboard";
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as EmailLinkRequestBody;
    const type = body.type;
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";
    const safeNext = sanitizeNext(body.redirectNext);

    if (!type || !["magiclink", "recovery", "signup"].includes(type)) {
      return NextResponse.json({ error: "Invalid link type." }, { status: 400 });
    }

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    if (type === "signup" && password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const supabaseAdmin = createServerClient();
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: "Authentication service is not configured." },
        { status: 500 }
      );
    }

    if (!isGmailConfigured) {
      return NextResponse.json(
        { error: "Email delivery service (Gmail SMTP) is not configured." },
        { status: 500 }
      );
    }

    const origin = resolveOrigin(req);
    const targetNext = type === "recovery" ? "/reset-password" : safeNext;
    const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(targetNext)}`;

    const linkResult =
      type === "signup"
        ? await supabaseAdmin.auth.admin.generateLink({
            type: "signup",
            email,
            password,
            options: { redirectTo },
          })
        : await supabaseAdmin.auth.admin.generateLink({
            type,
            email,
            options: { redirectTo },
          });

    if (linkResult.error) {
      const msg = linkResult.error.message || "Could not generate email link.";
      const lower = msg.toLowerCase();

      if (type === "recovery" && (lower.includes("not found") || lower.includes("no user"))) {
        return NextResponse.json({
          ok: true,
          message: `If an account exists for ${email}, a password reset link has been sent.`,
        });
      }

      if (type === "signup" && (lower.includes("already") || lower.includes("registered"))) {
        return NextResponse.json(
          { error: "An account with this email already exists. Try Sign In or Reset Password." },
          { status: 409 }
        );
      }

      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const hashedToken = linkResult.data?.properties?.hashed_token;
    const actionUrl = hashedToken
      ? `${origin}/auth/callback?token_hash=${encodeURIComponent(hashedToken)}&type=${encodeURIComponent(type)}&next=${encodeURIComponent(targetNext)}`
      : linkResult.data?.properties?.action_link;

    if (!actionUrl) {
      return NextResponse.json(
        { error: "Failed to build verification link." },
        { status: 500 }
      );
    }

    const template =
      type === "recovery"
        ? buildPasswordResetEmail({ actionUrl, recipientEmail: email })
        : type === "signup"
          ? buildSignupConfirmEmail({ actionUrl, recipientEmail: email })
          : buildMagicLinkEmail({ actionUrl, recipientEmail: email });

    await sendEmail({
      to: email,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });

    const message =
      type === "recovery"
        ? `Password reset link sent to ${email}. Check your inbox (and Spam folder).`
        : type === "signup"
          ? `Verification link sent to ${email}. Open the email to activate your Owner Studio.`
          : `Sign-in link sent to ${email}. Open the link in your inbox to continue.`;

    return NextResponse.json({ ok: true, message });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to send email.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
