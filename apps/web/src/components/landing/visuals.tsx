/** The product's own screens, drawn as live HTML for the landing page. Every piece is decorative (aria-hidden); its host carries the label. */

export function HeroWindow() {
  return (
    <>
      <div className="ly-piece ly-piece--main lp-win" aria-hidden="true" data-ly-steps="800">
        <div className="lp-win__bar">
          <span className="lp-dots">
            <i />
            <i />
            <i />
          </span>
          <span>Survey Harness · แบบสอบถามหลังใช้บริการ</span>
        </div>
        <div className="lp-win__body">
          <div className="lp-chat">
            <div className="lp-msg lp-msg--me">
              ทำแบบสอบถามหลังใช้บริการ ให้คะแนน 1 ถึง 5 ถ้าต่ำกว่า 2 ให้ถามสาเหตุ
            </div>
            <div className="lp-tool" data-step>
              add_question
            </div>
            <div className="lp-msg lp-msg--bot" data-step>
              เพิ่มคำถามให้คะแนนแล้ว
            </div>
            <div className="lp-tool" data-step>
              add_question
            </div>
            <div className="lp-msg lp-msg--bot" data-step>
              เพิ่มคำถามสาเหตุ และเงื่อนไข ถ้าต่ำกว่า 2
            </div>
            <div className="lp-input">พิมพ์ข้อความถึง AI</div>
          </div>
          <div className="lp-canvas">
            <div className="lp-canvas__head">
              <h4>แบบสอบถามหลังใช้บริการ</h4>
              <span className="lp-chip">ร่างล่าสุด</span>
            </div>
            <div className="lp-q">
              <b>1. ให้คะแนนบริการวันนี้</b>
              <div className="lp-scale">
                <span>1</span>
                <span>2</span>
                <span>3</span>
                <span className="is-on">4</span>
                <span>5</span>
              </div>
            </div>
            <div className="lp-q" data-step>
              <b>2. อะไรที่เราควรปรับปรุง</b>
              <small>แสดงเมื่อคะแนนต่ำกว่า 2</small>
              <div className="lp-field">พิมพ์คำตอบ</div>
            </div>
            <div className="lp-q" data-step>
              <b>3. คุณรู้จักเราจากช่องทางไหน</b>
              <div className="lp-opt">
                <span className="is-on">เพื่อนแนะนำ</span>
                <span>โซเชียล</span>
                <span>ค้นหาเอง</span>
              </div>
            </div>
            <div className="lp-q" data-step>
              <b>4. อยากให้ติดต่อกลับหรือไม่</b>
              <div className="lp-opt">
                <span>ติดต่อกลับ</span>
                <span className="is-on">ไม่ต้อง</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="ly-piece ly-piece--note lp-card" aria-hidden="true">
        <div className="lp-card__row">
          <p className="lp-card__title">ตรวจตรรกะ</p>
          <span className="lp-chip lp-chip--ok">ผ่าน</span>
        </div>
        <div className="lp-line">
          <i>✓</i>
          <span>ไม่พบช่องว่างของเงื่อนไข</span>
        </div>
        <div className="lp-line">
          <i>✓</i>
          <span>ทุกข้อมีเส้นทางไปถึง</span>
        </div>
      </div>
    </>
  );
}

export function LogicCheck() {
  return (
    <div className="lp-card" aria-hidden="true" style={{ borderRadius: 12 }}>
      <div className="lp-card__row">
        <p className="lp-card__title">ผลตรวจตรรกะ</p>
        <span className="lp-chip lp-chip--bad">พบ 1 ปัญหา</span>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 14 }}>
        <b style={{ fontWeight: 500 }}>ช่องว่างหลังข้อ 1.</b> ผู้ตอบที่ให้ 2 พอดีไม่ตรงเงื่อนไขใดเลย
      </p>
      <div className="lp-numline">
        <span>1</span>
        <span className="is-gap">2</span>
        <span>3</span>
        <span>4</span>
        <span>5</span>
      </div>
      <div className="lp-cond">
        <code>{"< 2"}</code>
        <span>แสดงข้อ “อะไรที่เราควรปรับปรุง”</span>
      </div>
      <div className="lp-cond">
        <code>{">= 3"}</code>
        <span>แสดงข้อ “ชอบอะไรที่สุด”</span>
      </div>
      <div className="lp-cond is-gap">
        <code>= 2</code>
        <span>ไม่มีข้อใดแสดง</span>
      </div>
      <div className="lp-fix">
        <span>
          AI แก้ <span className="lp-mono">{">= 3"}</span> เป็น{" "}
          <span className="lp-mono">{">= 2"}</span>
        </span>
        <span className="lp-chip lp-chip--ok">ตรวจซ้ำผ่าน</span>
      </div>
    </div>
  );
}

export function ReadinessSheet() {
  return (
    <div className="lp-sheet" aria-hidden="true">
      <div className="lp-card__row">
        <h4>เผยแพร่ฟอร์ม</h4>
        <span className="lp-chip lp-chip--warn">ติดอยู่ 2 เรื่อง</span>
      </div>
      <div className="lp-sheet__group">
        <div className="lp-sheet__label">ต้องแก้ก่อนเผยแพร่</div>
        <div className="lp-sheet__row">
          <span>
            กรณีทดสอบ “ให้ 2 พอดี” ไม่ผ่าน
            <small>คาดว่าจะแสดงข้อ “ชอบอะไรที่สุด” แต่ไม่แสดง</small>
          </span>
          <span className="lp-sheet__go">ไปที่ข้อ 1</span>
        </div>
        <div className="lp-sheet__row">
          <span>
            เงื่อนไข <span className="lp-mono">{"< 2"}</span> ยังไม่มีกรณีทดสอบ
            <small>เพิ่มกรณีทดสอบที่ให้ 1</small>
          </span>
          <span className="lp-sheet__go">ไปที่ข้อ 1</span>
        </div>
      </div>
      <div className="lp-sheet__group">
        <div className="lp-sheet__label">กรณีทดสอบ</div>
        <div className="lp-sheet__row">
          <span>ให้ 2 แล้วแสดงข้อ “ชอบอะไรที่สุด”</span>
          <span className="lp-chip lp-chip--bad">ไม่ผ่าน</span>
        </div>
        <div className="lp-sheet__row">
          <span>ให้ 5 แล้วแสดงข้อ “ชอบอะไรที่สุด”</span>
          <span className="lp-chip lp-chip--ok">ผ่าน</span>
        </div>
      </div>
      <div className="lp-sheet__foot">
        <span>เผยแพร่ได้เมื่อไม่มีเรื่องที่ติดอยู่</span>
        <span className="lp-fake-btn">เผยแพร่เป็น v2</span>
      </div>
    </div>
  );
}

export function RespondentPhones() {
  return (
    <>
      <div className="lp-phone" aria-hidden="true">
        <div className="lp-prog">
          <i />
        </div>
        <div className="lp-phone__body">
          <h4>ให้คะแนนบริการวันนี้</h4>
          <div className="lp-scale">
            <span>1</span>
            <span className="is-on">2</span>
            <span>3</span>
            <span>4</span>
            <span>5</span>
          </div>
          <h4>อะไรที่เราควรปรับปรุง</h4>
          <div
            className="lp-field"
            style={{ height: 76, alignItems: "flex-start", paddingTop: 10 }}
          >
            รอนานเกินไปตอนชำระเงิน
          </div>
        </div>
        <div className="lp-phone__foot">
          <span className="lp-saved">บันทึกแล้ว</span>
          <span style={{ color: "#0f766e", fontWeight: 500 }}>ทำต่อภายหลัง</span>
        </div>
      </div>
      <div className="lp-phone" aria-hidden="true">
        <div className="lp-prog">
          <i />
        </div>
        <div className="lp-phone__body">
          <h4>ให้คะแนนบริการวันนี้</h4>
          <div className="lp-scale">
            <span>1</span>
            <span className="is-on">2</span>
            <span>3</span>
          </div>
        </div>
        <div />
        <div className="lp-dim" />
        <div className="lp-sheet-m">
          <h4>ทำต่อภายหลัง</h4>
          <p>เปิดลิงก์นี้บนเครื่องไหนก็ทำต่อจากข้อที่ค้างไว้ได้</p>
          <div className="lp-field lp-mono" style={{ overflow: "hidden", whiteSpace: "nowrap" }}>
            …/f/kd82/continue/q7p4
          </div>
          <span
            className="lp-fake-btn"
            style={{ background: "#171717", color: "#fafafa", justifyContent: "center" }}
          >
            คัดลอกลิงก์
          </span>
        </div>
      </div>
    </>
  );
}
