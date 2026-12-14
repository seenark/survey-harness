import { useEffect, useState } from "react";

import { Koala } from "@/components/koala";
import { authClient } from "@/lib/auth-client";
import { fetchMe } from "@/lib/me";

import { HeroWindow, LogicCheck, ReadinessSheet, RespondentPhones } from "./visuals";

const SIGN_IN = "เข้าสู่ระบบด้วย Google";

const signIn = () => void authClient.signIn.social({ provider: "google", callbackURL: "/forms" });

/** Page type, radius and button look before first paint (head script), and again on mount for client-side arrivals. */
export const HTML_ATTRS = { type: "software", radius: "sharp", buttons: "pill" } as const;

let kitBooted = false;

/** The kit's scripts are plain modules that wire the page on import; later visits re-run their init.
 *  Dynamic import: they are static files in public/assets, outside the bundle. */
async function bootKit() {
  for (const file of ["system", "motion/motion", "layout/layout"]) {
    const mod = await import(/* @vite-ignore */ `/assets/${file}.js`);
    if (kitBooted) mod.default?.init?.();
  }
  kitBooted = true;
}

function useLandingKit() {
  useEffect(() => {
    const root = document.documentElement;
    Object.entries(HTML_ATTRS).forEach(([k, v]) => (root.dataset[k] = v));
    root.dataset.motion = "";
    let cancelled = false;
    // A full load, not a client navigation: the kit's global CSS and scripts must not follow into the app.
    fetchMe()
      .then((me) => {
        if (me && !cancelled) window.location.replace("/forms");
      })
      .catch(() => undefined);
    void bootKit();
    return () => {
      cancelled = true;
      Object.keys(HTML_ATTRS).forEach((k) => delete root.dataset[k]);
      delete root.dataset.motion;
    };
  }, []);
}

function SignInButton({
  variant = "primary",
  label = SIGN_IN,
}: {
  variant?: "primary" | "secondary";
  label?: string;
}) {
  return (
    <button type="button" className={`btn btn--${variant}`} onClick={signIn}>
      {label}
    </button>
  );
}

function useMcpUrl() {
  const [url, setUrl] = useState("/mcp");
  useEffect(() => setUrl(`${window.location.origin}/mcp`), []);
  return url;
}

function McpUrl() {
  const url = useMcpUrl();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="lp-url">
      <code aria-label="MCP URL">{url}</code>
      <button type="button" className="btn btn--secondary" onClick={() => void copy()}>
        {copied ? "คัดลอกแล้ว" : "คัดลอก URL"}
      </button>
    </div>
  );
}

/** The connector dialog an AI client shows when you add a server: drawn as live HTML, the URL is this site's own. */
function ConnectorDialog() {
  const url = useMcpUrl();
  return (
    <div className="lp-card lp-dialog" aria-hidden="true">
      <div className="lp-card__row">
        <p className="lp-card__title">เพิ่มเซิร์ฟเวอร์ MCP</p>
        <ul className="lp-clients">
          {CLIENTS.map(([icon]) => (
            <li key={icon}>
              <img
                className={icon === "claude" ? "ic" : "ic ic-ink"}
                data-icon={icon}
                src={`/assets/icons/${icon}.svg`}
                alt=""
                width={22}
                height={22}
              />
            </li>
          ))}
        </ul>
      </div>
      <div className="lp-dialog__label">URL ของเซิร์ฟเวอร์</div>
      <div className="lp-field lp-dialog__url">{url}</div>
      <div className="lp-dialog__label">coforms จะทำได้</div>
      <ul className="lp-can">
        <li>
          <i className="lp-can__ok">✓</i>
          สร้างและแก้ไขคำถาม
        </li>
        <li>
          <i className="lp-can__ok">✓</i>
          รันกรณีทดสอบและอ่านผลตรวจตรรกะ
        </li>
        <li>
          <i className="lp-can__no">–</i>
          เผยแพร่เอง ต้องให้คุณกดยืนยัน
        </li>
      </ul>
      <div className="lp-dialog__foot">
        <span className="lp-dialog__btn">ยกเลิก</span>
        <span className="lp-dialog__btn is-on">อนุญาต</span>
      </div>
    </div>
  );
}

const NAV = [
  ["#logic", "ตรวจตรรกะ"],
  ["#publish", "ทดสอบ"],
  ["#respond", "ผู้ตอบ"],
  ["#connect", "เชื่อมต่อ"],
] as const;

const CLIENTS = [
  ["claude", "Claude"],
  ["openai", "ChatGPT"],
  ["cursor", "Cursor"],
] as const;

export function Landing() {
  useLandingKit();
  return (
    <>
      {/*
        type: software · radius sharp · type plex (brand colours, not dealt) · buttons pill · mark ring
        deal: hero collage, nav centre, close word, footer columns, rhythm space, no grounds, no effect
        moment: word-highlight in #problem (statement, scrolls)
      */}
      <header className="nav nav--centre">
        <div className="wrap nav__bar">
          <a className="skip-link" href="#top">
            ข้ามไปที่เนื้อหา
          </a>
          <a className="nav__logo" href="#top">
            <span className="mark" data-mark="ring" aria-hidden="true" />
            coforms
          </a>
          <nav className="nav__links" aria-label="เมนูหลัก">
            {NAV.map(([href, label]) => (
              <div className="nav__item" key={href}>
                <a className="nav__link" href={href}>
                  {label}
                </a>
              </div>
            ))}
          </nav>
          <div className="nav__actions">
            <SignInButton label="เข้าสู่ระบบ" />
          </div>
          <button className="nav__toggle" type="button" aria-expanded="false" aria-label="เมนู">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path
                d="M2 5h14M2 13h14"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <main id="top">
        <section className="hero hero--collage" data-enter aria-labelledby="hero-h">
          <div className="wrap">
            <div className="hero-text grid hero__grid">
              <div className="hero__text span-5">
                <h1 id="hero-h">สร้างแบบสอบถามออนไลน์ด้วย AI ที่คุณใช้อยู่แล้ว</h1>
                <p className="hero__lead">
                  บอก Claude, ChatGPT หรือ Cursor ว่าอยากถามอะไร แล้วดูฟอร์มเกิดขึ้นข้างแชต
                  ระบบตรวจตรรกะของทุกคำถามให้ก่อนเผยแพร่ แล้วส่งลิงก์ให้ผู้ตอบ
                </p>
                <div className="btn-row">
                  <SignInButton />
                  <a className="btn btn--secondary" href="#connect">
                    ดูวิธีเชื่อมต่อ
                  </a>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <Koala
                    pose="waving"
                    size={88}
                    style={{
                      flex: "none",
                      ["--koala-fur" as string]: "#9ca3af",
                      ["--koala-muzzle" as string]: "#f3f4f6",
                      ["--koala-ink" as string]: "#171717",
                      ["--koala-eye" as string]: "#171717",
                      ["--koala-accent" as string]: "#0f766e",
                    }}
                  />
                  <p className="hero__proof">
                    ตรวจ 3 แบบ: ช่องว่างของเงื่อนไข เงื่อนไขที่วนกลับ และข้อที่ไม่มีวันแสดง
                  </p>
                </div>
              </div>
              <div
                className="hero__art span-6 start-7"
                role="img"
                aria-label="แชตกับ AI อยู่ข้างผืนงานของฟอร์ม คำถามปรากฏทีละข้อ และบัตรผลตรวจตรรกะผ่าน"
              >
                <HeroWindow />
              </div>
            </div>
          </div>
        </section>

        <section
          className="section statement"
          id="problem"
          data-moment="word-highlight"
          aria-label="ช่องว่างที่มองไม่เห็น"
        >
          <div className="wrap">
            <p className="t-label">ช่องว่างที่มองไม่เห็น</p>
            <p className="mo-wh__text">
              เงื่อนไข {"<"} 2 กับ {">="} 3 ทิ้งช่องว่างไว้ ผู้ตอบที่ให้ 2 พอดี ไม่ตรงเงื่อนไขไหนเลย
              และไม่เห็นคำถามต่อเนื่องเลย ตัวตรวจของเรา <strong>หาช่องว่างแบบนี้</strong> ให้ก่อนเผยแพร่ทุกครั้ง
            </p>
          </div>
        </section>

        <section className="section" id="logic" aria-labelledby="logic-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="logic-h">
                ตัวตรวจหาช่องว่างของเงื่อนไข.{" "}
                <span className="muted">เงื่อนไขที่วนกลับและข้อที่ไม่มีวันแสดงก็ด้วย</span>
              </h2>
            </div>
            <div className="grid lp-split">
              <ul className="lp-list span-5">
                <li>
                  <b>ช่องว่าง</b>
                  <span>ค่าที่ไม่ตรงเงื่อนไขใดเลย</span>
                </li>
                <li>
                  <b>เงื่อนไขที่วนกลับ</b>
                  <span>ข้อที่เงื่อนไขอ้างถึงกันเป็นวง</span>
                </li>
                <li>
                  <b>ข้อที่ไม่มีวันถึง</b>
                  <span>ไม่มีเส้นทางใดนำไปถึง</span>
                </li>
              </ul>
              <div
                className="lp-stage span-6 start-7"
                role="img"
                aria-label="ผลตรวจตรรกะ: ผู้ตอบที่ให้ 2 พอดีไม่ตรงเงื่อนไขใด AI แก้เงื่อนไขแล้วตรวจซ้ำผ่าน"
              >
                <LogicCheck />
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="publish" aria-labelledby="publish-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="publish-h">
                กรณีทดสอบต้องผ่านก่อนเผยแพร่. <span className="muted">ใบตรวจความพร้อมบอกว่าติดอะไร</span>
              </h2>
            </div>
            <div className="grid lp-split">
              <ul className="lp-list span-5">
                <li>
                  <b>ปุ่มเผยแพร่กดได้ตลอด</b>
                  <span>ใบตรวจความพร้อมเปิดขึ้นพร้อมเหตุผลเป็นภาษาไทย</span>
                </li>
                <li>
                  <b>กรณีทดสอบที่ไม่ผ่าน</b>
                  <span>บอกว่าผลต่างจากที่คาดไว้อย่างไร เพื่อให้คุณสั่ง AI แก้ได้</span>
                </li>
                <li>
                  <b>ผ่านครบ</b>
                  <span>ยืนยันเผยแพร่เป็นเวอร์ชันใหม่ แล้วรับลิงก์สาธารณะ</span>
                </li>
              </ul>
              <div
                className="lp-stage span-6 start-7"
                role="img"
                aria-label="ใบตรวจความพร้อมของฟอร์ม ติดอยู่ 2 เรื่อง พร้อมรายการกรณีทดสอบผ่านและไม่ผ่าน"
              >
                <ReadinessSheet />
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="respond" aria-labelledby="respond-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="respond-h">
                ผู้ตอบทำต่อบนมือถือได้ทุกเมื่อ. <span className="muted">คำตอบบันทึกให้อัตโนมัติ</span>
              </h2>
            </div>
            <div className="grid lp-split">
              <ul className="lp-list span-5">
                <li>
                  <b>แถบความคืบหน้า</b>
                  <span>บางๆ อยู่ด้านบน ไม่รบกวนการอ่าน</span>
                </li>
                <li>
                  <b>บันทึกอัตโนมัติ</b>
                  <span>ผู้ตอบเห็นเพียงข้อความเล็กๆ ว่าบันทึกแล้ว</span>
                </li>
                <li>
                  <b>ทำต่อภายหลัง</b>
                  <span>ลิงก์สำหรับเปิดต่อบนเครื่องไหนก็ได้</span>
                </li>
              </ul>
              <div
                className="lp-stage lp-stage--phones span-6 start-7"
                role="img"
                aria-label="หน้าตอบแบบสอบถามบนมือถือ มีแถบความคืบหน้า สถานะบันทึกแล้ว และแผ่นทำต่อภายหลังพร้อมลิงก์"
              >
                <RespondentPhones />
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="connect" aria-labelledby="connect-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="connect-h">
                เชื่อม AI กับ coforms ด้วย URL เดียว.{" "}
                <span className="muted">AI สร้างและแก้ แต่เผยแพร่เองไม่ได้</span>
              </h2>
            </div>
            <div className="grid lp-split">
              <div className="span-5">
                <ol className="lp-steps">
                  <li>
                    <b>1</b>
                    <span>คัดลอก URL ของเซิร์ฟเวอร์ MCP</span>
                  </li>
                  <li>
                    <b>2</b>
                    <span>วางในหน้าตั้งค่า MCP ของ AI ที่คุณใช้</span>
                  </li>
                  <li>
                    <b>3</b>
                    <span>เข้าสู่ระบบด้วย Google แล้วอนุญาตให้ AI เข้าถึงฟอร์มของคุณ</span>
                  </li>
                </ol>
                <div style={{ marginTop: "var(--s-6)", display: "grid", gap: "var(--s-5)" }}>
                  <McpUrl />
                  <div className="btn-row">
                    <SignInButton variant="secondary" />
                  </div>
                </div>
              </div>
              <div
                className="lp-stage span-6 start-7"
                role="img"
                aria-label="หน้าต่างเพิ่มเซิร์ฟเวอร์ MCP ใน Claude, ChatGPT และ Cursor: วาง URL ของเซิร์ฟเวอร์ แล้วอนุญาตให้ AI สร้างและแก้คำถาม รันกรณีทดสอบ แต่ไม่เผยแพร่เอง"
              >
                <ConnectorDialog />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer closing" id="contact" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing__cta close--word">
            <div className="section-head--split">
              <div>
                <h2 id="close-h">เริ่มสร้างฟอร์มแรกของคุณ</h2>
                <p className="t-lead">เข้าสู่ระบบแล้วเชื่อม AI ที่คุณใช้อยู่ ใช้เวลาไม่กี่นาที</p>
              </div>
              <SignInButton />
            </div>
            <p className="close__word" aria-hidden="true">
              coforms
            </p>
          </div>
          <div className="closing__links">
            <div className="grid">
              <div className="span-4 stack-4">
                <a className="nav__logo" href="#top">
                  <span className="mark" data-mark="ring" aria-hidden="true" />
                  coforms
                </a>
                <p className="footer__lede">สร้างแบบสอบถามออนไลน์ผ่านแชตกับ AI ของคุณเอง</p>
              </div>
              <div className="span-4 footer__col">
                <h3>ผลิตภัณฑ์</h3>
                <ul>
                  <li>
                    <a href="#logic">ตรวจตรรกะ</a>
                  </li>
                  <li>
                    <a href="#publish">ทดสอบก่อนเผยแพร่</a>
                  </li>
                  <li>
                    <a href="#respond">หน้าตอบบนมือถือ</a>
                  </li>
                </ul>
              </div>
              <div className="span-4 footer__col">
                <h3>เริ่มต้น</h3>
                <ul>
                  <li>
                    <a href="#connect">เชื่อมต่อ AI</a>
                  </li>
                </ul>
              </div>
            </div>
            <div className="footer__legal">
              <span>© 2026 coforms</span>
              <div className="socials" />
              <span>ชื่อผลิตภัณฑ์และโลโก้เป็นเครื่องหมายการค้าของเจ้าของ</span>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
