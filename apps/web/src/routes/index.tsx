import { createFileRoute } from "@tanstack/react-router";

import { HTML_ATTRS, Landing } from "@/components/landing/landing";
import landingCss from "@/components/landing/landing.css?url";

const TITLE = "Survey Harness: แบบสอบถามออนไลน์ที่สร้างผ่านแชตกับ AI สำหรับทีมธุรกิจ";
const DESCRIPTION =
  "สร้างแบบสอบถามผ่านแชตกับ Claude, ChatGPT หรือ Cursor ที่คุณใช้อยู่ ระบบตรวจตรรกะและชุดทดสอบก่อนเผยแพร่ แล้วส่งลิงก์ให้ผู้ตอบ";

// The kit's page-level state, set before first paint: html attributes, and the hero entrance guard.
const BOOT = `(function(){var d=document.documentElement,a=${JSON.stringify(HTML_ATTRS)};for(var k in a)d.dataset[k]=a[k];d.dataset.motion='';d.classList.add('m-enter','mo-js');setTimeout(function(){d.classList.add('m-enter-done')},700);setTimeout(function(){d.classList.add('mo-safe')},2500)})()`;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { name: "site-kind", content: "software" },
      { name: "page-type", content: HTML_ATTRS.type },
      { property: "og:type", content: "website" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:image", content: "/assets/share.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", href: "/assets/favicon.svg", type: "image/svg+xml" },
      // Kit order: system, cards, motion, backgrounds, layout, icons; then our palette and page CSS.
      ...[
        "system.css",
        "ui/cards.css",
        "motion/motion.css",
        "backgrounds/backgrounds.css",
        "layout/layout.css",
        "icons/icon.css",
        "ui/base.css",
      ].map((f) => ({ rel: "stylesheet", href: `/assets/${f}` })),
      { rel: "stylesheet", href: landingCss },
      { rel: "modulepreload", href: "/assets/moments/moments.js" },
      { rel: "modulepreload", href: "/assets/moments/lib.js" },
      { rel: "modulepreload", href: "/assets/moments/word-highlight/moment.js" },
    ],
    scripts: [{ children: BOOT }, { src: "/assets/backgrounds/backgrounds.js" }],
  }),
  component: Landing,
});
