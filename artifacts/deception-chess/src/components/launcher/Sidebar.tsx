import React from "react";
import { Play, SlidersHorizontal } from "lucide-react";
import { FaLinkedin, FaGithub } from "react-icons/fa6";
import { SiGmail } from "react-icons/si";

export type NavTab = "PLAY" | "LOBBY" | "SETTINGS";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  onOpenProfile,
  onOpenSettings,
}) => {
  return (
    <aside className="w-[250px] shrink-0 h-full bg-[#08080a] border-r border-neutral-800/40 flex flex-col justify-between p-4 z-20 relative select-none">
      {/* Top Section: Logo & Navigation */}
      <div className="flex flex-col space-y-5">
        {/* Sidebar Logo Container */}
        <div className="flex flex-col items-center justify-center pt-2 pb-1">
          <img
            src="/logo_transparent.webp"
            alt="Hidden Gambit"
            decoding="async"
            className="h-28 w-auto object-contain cursor-pointer"
            onClick={() => onSelectTab("LOBBY")}
          />
        </div>

        {/* Navigation Button List */}
        <nav className="flex flex-col space-y-2">
          <button
            onClick={() => onSelectTab("PLAY")}
            className={`group relative w-full h-11 px-4 flex items-center space-x-3 rounded-lg text-left transition-all duration-150 active:scale-[0.98] cursor-pointer ${
              activeTab === "PLAY"
                ? "bg-red-950/50 border border-red-500/80 text-white shadow-[0_2px_12px_rgba(220,38,38,0.25)] font-semibold"
                : "bg-[#0c0c10] hover:bg-[#121218] border border-neutral-800/80 hover:border-neutral-700 text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <Play
              className={`w-4 h-4 shrink-0 transition-colors duration-150 ${
                activeTab === "PLAY" ? "text-red-500 fill-red-500/20" : "text-neutral-500 group-hover:text-neutral-300"
              }`}
            />
            <span className="font-tech font-bold tracking-wider text-xs uppercase">
              PLAY
            </span>
          </button>

          {/* SETTINGS Button */}
          <button
            onClick={() => onOpenSettings ? onOpenSettings() : onSelectTab("SETTINGS")}
            className={`group relative w-full h-11 px-4 flex items-center space-x-3 rounded-lg text-left transition-all duration-150 active:scale-[0.98] cursor-pointer ${
              activeTab === "SETTINGS"
                ? "bg-red-950/50 border border-red-500/80 text-white shadow-[0_2px_12px_rgba(220,38,38,0.25)] font-semibold"
                : "bg-[#0c0c10] hover:bg-[#121218] border border-neutral-800/80 hover:border-neutral-700 text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <SlidersHorizontal
              className={`w-4 h-4 shrink-0 transition-colors duration-150 ${
                activeTab === "SETTINGS" ? "text-red-500" : "text-neutral-500 group-hover:text-neutral-300"
              }`}
            />
            <span className="font-tech font-bold tracking-wider text-xs uppercase">
              SETTINGS
            </span>
          </button>
        </nav>
      </div>

      {/* Bottom Section: Community Socials */}
      <div className="flex flex-col space-y-4 pt-3 border-t border-neutral-800/40">
        {/* Community Social Links */}
        <div className="flex items-center justify-around px-1 text-neutral-400">
          <button
            type="button"
            onClick={() => window.open("https://www.linkedin.com/in/s-vasudev-b299ab337/", "_blank", "noopener,noreferrer")}
            aria-label="LinkedIn"
            className="hover:text-red-500 transition-colors p-1.5 cursor-pointer"
          >
            <FaLinkedin className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => { window.location.href = "mailto:vasudev00010@gmail.com"; }}
            aria-label="Gmail"
            className="hover:text-red-500 transition-colors p-1.5 cursor-pointer"
          >
            <SiGmail className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => window.open("https://github.com/vasudev196006", "_blank", "noopener,noreferrer")}
            aria-label="GitHub"
            className="hover:text-red-500 transition-colors p-1.5 cursor-pointer"
          >
            <FaGithub className="w-5 h-5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
