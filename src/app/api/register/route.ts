import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getAuthenticatedUserFromRequest } from "@/lib/supabase/auth";
import { addLocalStorefront } from "@/lib/data/seedStorefronts";
import { resolveExpressPlotLocation } from "@/lib/constants/initialCities";
import { normalizeExternalUrl } from "@/lib/utils";
import { BusinessStorefront } from "@/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const isExpressMode = body.mode === "express";

    const cleanPhone = (body.whatsapp_phone || "").replace(/[^0-9]/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit Indian WhatsApp mobile number." },
        { status: 400 }
      );
    }

    let resolvedName = typeof body.name === "string" ? body.name.trim() : "";
    let resolvedTagline = typeof body.tagline === "string" ? body.tagline.trim() : "";
    let resolvedDescription = typeof body.description === "string" ? body.description.trim() : "";
    let resolvedCategory = body.category_id;
    let resolvedCity = typeof body.city_name === "string" ? body.city_name.trim() : "";
    let resolvedState = typeof body.state_name === "string" ? body.state_name.trim() : "India";
    let resolvedLat = Number(body.lat);
    let resolvedLon = Number(body.lon);
    let resolvedGoogleMapsUrl = normalizeExternalUrl(body.google_maps_url);
    let resolvedOwnerEmail =
      typeof body.owner_email === "string" ? body.owner_email.trim().toLowerCase() : "";

    if (isExpressMode) {
      const rawShopInput = (typeof body.shop_input === "string" ? body.shop_input : resolvedName).trim();
      if (!rawShopInput || rawShopInput.length < 2) {
        return NextResponse.json(
          { error: "Please enter your shop name or Google Maps link (at least 2 characters)." },
          { status: 400 }
        );
      }

      const resolved = resolveExpressPlotLocation(rawShopInput, resolvedCity, cleanPhone);
      if (resolved.businessName.length < 2) {
        return NextResponse.json(
          { error: "Business name must be at least 2 characters." },
          { status: 400 }
        );
      }

      resolvedName = resolved.businessName;
      resolvedCity = resolved.cityName;
      resolvedState = resolved.stateName;
      resolvedLat = resolved.lat;
      resolvedLon = resolved.lon;
      resolvedCategory = resolvedCategory || resolved.categoryId;
      resolvedGoogleMapsUrl = resolvedGoogleMapsUrl || normalizeExternalUrl(resolved.googleMapsUrl);
      resolvedTagline = resolvedTagline || `Direct WhatsApp storefront in ${resolvedCity}`;
      resolvedDescription =
        resolvedDescription ||
        "Claimed via 10-Second Express Setup. Direct customer inquiries live on Spotlight Bazaar.";
      if (!resolvedOwnerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedOwnerEmail)) {
        resolvedOwnerEmail = `express.${cleanPhone}@concierge.spotlightbazaar.in`;
      }
    } else {
      if (!resolvedName || resolvedName.length < 2) {
        return NextResponse.json(
          { error: "Business name must be at least 2 characters." },
          { status: 400 }
        );
      }
      if (!resolvedCategory) {
        return NextResponse.json({ error: "Category is required." }, { status: 400 });
      }
      if (!resolvedCity) {
        return NextResponse.json({ error: "City is required." }, { status: 400 });
      }
      if (!resolvedOwnerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedOwnerEmail)) {
        return NextResponse.json(
          { error: "A valid business owner email address is required to claim this 3D plot." },
          { status: 400 }
        );
      }
      if (!Number.isFinite(resolvedLat) || !Number.isFinite(resolvedLon)) {
        resolvedLat = 26.1445;
        resolvedLon = 91.7362;
      }
    }

    const {
      pincode,
      instagram_handle,
      website_url,
      starting_price,
      facing_bearing,
      road_anchor_lat,
      road_anchor_lon,
      connector_type,
    } = body;

    const validConnectorType =
      connector_type === "osm_road" ||
      connector_type === "colony_branch" ||
      connector_type === "frontage"
        ? connector_type
        : null;

    const safeWebsiteUrl = normalizeExternalUrl(website_url);

    // Slug generation
    const baseSlug = `${resolvedName} ${resolvedCity}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const randomSuffix = Math.random().toString(36).substring(2, 6);
    const slug = `${baseSlug}-${randomSuffix}`;

    // Database & Authentication Setup
    const supabase = createServerClient();
    let ownerId: string | null = null;
    let businessId = `sb-temp-${Date.now()}`;
    let persistedToDb = false;

    if (supabase) {
      try {
        const authUser = await getAuthenticatedUserFromRequest(req);

        if (authUser && authUser.id && (authUser.email || "").toLowerCase() === resolvedOwnerEmail) {
          ownerId = authUser.id;
        } else {
          try {
            const { data: created } = await supabase.auth.admin.createUser({
              email: resolvedOwnerEmail,
              email_confirm: true,
            });

            if (created?.user?.id) {
              ownerId = created.user.id;
            } else {
              const { data: listData } = await supabase.auth.admin.listUsers({ perPage: 1000 });
              const existing = listData?.users?.find(
                (u) => (u.email || "").toLowerCase() === resolvedOwnerEmail
              );
              if (existing?.id) {
                ownerId = existing.id;
              }
            }
          } catch (authErr) {
            console.warn("[/api/register] admin auth error, using fallback owner:", authErr);
          }
        }

        if (ownerId) {
          const { data: businessData, error: businessError } = await supabase
            .from("businesses")
            .insert({
              slug,
              owner_id: ownerId,
              owner_email: resolvedOwnerEmail,
              name: resolvedName,
              tagline: resolvedTagline || null,
              description: resolvedDescription || null,
              category_id: resolvedCategory,
              city_name: resolvedCity,
              state_name: resolvedState || "India",
              pincode: pincode || null,
              lat: resolvedLat,
              lon: resolvedLon,
              facing_bearing: typeof facing_bearing === "number" ? facing_bearing : null,
              road_anchor_lat: typeof road_anchor_lat === "number" ? road_anchor_lat : null,
              road_anchor_lon: typeof road_anchor_lon === "number" ? road_anchor_lon : null,
              connector_type: validConnectorType,
              whatsapp_phone: cleanPhone,
              instagram_handle: instagram_handle ? instagram_handle.replace(/^@/, "").trim() : null,
              website_url: safeWebsiteUrl,
              google_maps_url: resolvedGoogleMapsUrl,
              starting_price: starting_price || (isExpressMode ? "Direct Quote" : null),
              logo_url: null,
              is_verified: false,
              is_featured: false,
              verification_status: "none",
              status: "active",
              plot_config: isExpressMode ? { onboarding_mode: "express" } : {},
            })
            .select("id")
            .single();

          if (!businessError && businessData) {
            businessId = businessData.id;
            persistedToDb = true;
          } else if (businessError) {
            console.warn("[/api/register] DB insert warning, falling back to local registry:", businessError.message);
          }
        }
      } catch (dbErr) {
        console.warn("[/api/register] Supabase call failed, falling back to local registry:", dbErr);
      }
    }

    if (!ownerId) {
      ownerId = `local-owner-${resolvedOwnerEmail.replace(/[^a-z0-9]/g, "") || Date.now()}`;
    }

    const localStorefront: BusinessStorefront = {
      id: businessId,
      slug,
      name: resolvedName,
      tagline: resolvedTagline,
      description: resolvedDescription,
      category_id: resolvedCategory,
      city_name: resolvedCity,
      state_name: resolvedState || "India",
      pincode: pincode || "",
      lat: resolvedLat,
      lon: resolvedLon,
      facing_bearing: typeof facing_bearing === "number" ? facing_bearing : undefined,
      road_anchor_lat: typeof road_anchor_lat === "number" ? road_anchor_lat : undefined,
      road_anchor_lon: typeof road_anchor_lon === "number" ? road_anchor_lon : undefined,
      connector_type: validConnectorType || undefined,
      whatsapp_phone: cleanPhone,
      instagram_handle: instagram_handle ? instagram_handle.replace(/^@/, "").trim() : "",
      website_url: safeWebsiteUrl || undefined,
      google_maps_url: resolvedGoogleMapsUrl || undefined,
      starting_price: starting_price || (isExpressMode ? "Direct Quote" : ""),
      logo_url: undefined,
      owner_id: ownerId,
      owner_email: resolvedOwnerEmail,
      is_verified: false,
      is_featured: false,
      total_views: 1,
      total_leads: 0,
      portfolio: [],
      created_at: new Date().toISOString(),
    };
    addLocalStorefront(localStorefront);

    return NextResponse.json(
      {
        success: true,
        mode: isExpressMode ? "express" : "full",
        persisted_to_db: persistedToDb,
        id: businessId,
        slug,
        name: resolvedName,
        tagline: resolvedTagline,
        category_id: resolvedCategory,
        city_name: resolvedCity,
        state_name: resolvedState || "India",
        lat: resolvedLat,
        lon: resolvedLon,
        whatsapp_phone: cleanPhone,
        google_maps_url: resolvedGoogleMapsUrl || undefined,
        starting_price: localStorefront.starting_price,
        owner_email: resolvedOwnerEmail,
        message: "Storefront plot registered & claimed successfully!",
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
