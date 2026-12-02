import React from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { AUTH_CONFIG } from "@/lib/auth/constants";
import { verifyAdminSessionCookie } from "@/lib/auth/serverAuth";
import { hasPermission } from "@/lib/auth/rbacRules";

// Public Page Components (all non-admin routes)
import HomePage from "@/app/page";
import AboutPage from "@/app/about/page";
import JourneyPage from "@/app/about/journey/page";
import AppointmentsPage from "@/app/appointments/page";
import BlogPage from "@/app/blog/page";
import BlogDetailPage from "@/app/blog/[slug]/page";
import BreastConditionsPage from "@/app/breast-conditions/page";
import FaqPage from "@/app/faq/page";
import LandingDetailPage from "@/app/landing/[slug]/page";
import LocationDetailPage from "@/app/locations/[slug]/page";
import MedicalDisclaimerPage from "@/app/medical-disclaimer/page";
import PatientEducationPage from "@/app/patient-education/page";
import PatientGuidePage from "@/app/patient-guide/page";
import PatientStoriesPage from "@/app/patient-stories/page";
import PortfolioPage from "@/app/portfolio/page";
import PortfolioDetailPage from "@/app/portfolio/[slug]/page";
import PrivacyPolicyPage from "@/app/privacy-policy/page";
import ScreeningDiagnosisPage from "@/app/screening-diagnosis/page";
import ServicesPage from "@/app/services/page";
import ServiceDetailPage from "@/app/services/[slug]/page";
import ShareStoryPage from "@/app/share-story/page";
import TermsAndConditionsPage from "@/app/terms-and-conditions/page";
import TreatmentsPage from "@/app/treatments/page";
import DynamicSeoSlugPage from "@/app/[slug]/page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Visual Live Editor | Dr. Noopur Patel",
  robots: {
    index: false,
    follow: false,
  },
};

interface EditRouteProps {
  params: Promise<{ slug?: string[] }>;
}

export default async function VisualEditorCatchAllPage({ params }: EditRouteProps) {
  const { slug = [] } = await params;
  const targetEditUrl = slug.length > 0 ? `/edit/${slug.join("/")}` : "/edit";

  // 1. Strict Admin Authentication & RBAC Check
  const cookieStore = await cookies();
  const sessionCookie =
    cookieStore.get(AUTH_CONFIG.SESSION_COOKIE_NAME)?.value ||
    cookieStore.get(AUTH_CONFIG.LEGACY_SESSION_COOKIE_NAME)?.value;

  const { authenticated, user } = await verifyAdminSessionCookie(sessionCookie);

  if (!authenticated || !user) {
    redirect(`/admin/login?from=${encodeURIComponent(targetEditUrl)}`);
  }

  if (!hasPermission(user, "pages.edit")) {
    redirect("/admin");
  }

  // 2. Never allow /edit/admin or /edit/api
  if (slug[0] === "admin" || slug[0] === "api" || slug[0] === "dashboard") {
    notFound();
  }

  // 3. Render exact real public page component in Edit Mode
  if (slug.length === 0) {
    return <HomePage />;
  }

  if (slug.length === 1) {
    const seg = slug[0];
    switch (seg) {
      case "about":
        return <AboutPage />;
      case "appointments":
        return <AppointmentsPage />;
      case "blog":
        return <BlogPage />;
      case "breast-conditions":
        return <BreastConditionsPage />;
      case "case-studies":
        redirect("/edit/portfolio");
      case "contact":
        redirect("/edit/appointments");
      case "faq":
        return <FaqPage />;
      case "medical-disclaimer":
        return <MedicalDisclaimerPage />;
      case "patient-education":
        return <PatientEducationPage />;
      case "patient-guide":
        return <PatientGuidePage />;
      case "patient-resources":
        redirect("/edit/patient-guide");
      case "patient-stories":
        return <PatientStoriesPage />;
      case "portfolio":
        return <PortfolioPage />;
      case "privacy-policy":
        return <PrivacyPolicyPage />;
      case "screening-diagnosis":
        return <ScreeningDiagnosisPage />;
      case "services":
        return <ServicesPage />;
      case "share-story":
        return <ShareStoryPage />;
      case "terms-and-conditions":
        return <TermsAndConditionsPage />;
      case "treatments":
        return <TreatmentsPage />;
      default:
        return <DynamicSeoSlugPage params={Promise.resolve({ slug: seg })} />;
    }
  }

  if (slug.length === 2) {
    const [section, subSlug] = slug;
    switch (section) {
      case "about":
        if (subSlug === "journey") return <JourneyPage />;
        notFound();
      case "blog":
        return <BlogDetailPage params={Promise.resolve({ slug: subSlug })} />;
      case "landing":
        return <LandingDetailPage params={Promise.resolve({ slug: subSlug })} />;
      case "locations":
        return <LocationDetailPage params={Promise.resolve({ slug: subSlug })} />;
      case "portfolio":
        return <PortfolioDetailPage params={Promise.resolve({ slug: subSlug })} />;
      case "services":
        return <ServiceDetailPage params={Promise.resolve({ slug: subSlug })} />;
      default:
        notFound();
    }
  }

  notFound();
}
