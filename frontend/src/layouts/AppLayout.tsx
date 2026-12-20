import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { Sidebar } from "../components/layout/Sidebar";
import { PreviewBanner, Topbar } from "../components/layout/Topbar";
import { CommandPalette } from "../components/layout/CommandPalette";
import { ShortcutsHelp } from "../components/layout/ShortcutsHelp";
import { BackToTop } from "../components/ui/Reveal";
import { ScrollToTop } from "../lib/scroll";
import { ScrollReveal } from "../lib/ScrollReveal";
import { cn } from "../lib/utils";

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("meridian_sidebar_collapsed") === "1",
  );



  const toggleCollapse = () => {
    setCollapsed((v) => {
      localStorage.setItem("meridian_sidebar_collapsed", v ? "0" : "1");
      return !v;
    });
  };

  return (
    <div className="min-h-screen bg-canvas">
      {/* Keyboard users can jump straight past the navigation. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      <Sidebar
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
      />
      <div
        className={cn(
          "flex min-h-screen flex-col transition-all duration-200",
          collapsed ? "lg:pl-[68px]" : "lg:pl-[248px]",
        )}
      >
        <Topbar onOpenMenu={() => setMobileOpen(true)} />
        <PreviewBanner />
        <CommandPalette />
        <ShortcutsHelp />
        <ScrollToTop />
        <ScrollReveal />
        <BackToTop />
        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-5 outline-none sm:px-6 sm:py-6">
          <div id="page-content" className="mx-auto w-full max-w-[1400px]">
            <Outlet />
          </div>
        </main>
        <footer className="border-t border-line px-4 py-3 text-center text-2xs text-ink-faint sm:px-6">
          © {new Date().getFullYear()} Meridian Academy · School Management
          System
        </footer>
      </div>
    </div>
  );
}
