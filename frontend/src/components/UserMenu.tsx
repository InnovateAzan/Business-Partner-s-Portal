import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "./Icons";
import { TEXT_SIZES, applyTextSize, getTextSize } from "../lib/textSize";

type Props = {
  name: string;
  email?: string | null;
  role?: string;
  onLogout: () => void;
  onOpen?: () => void;
  /** Extra sections (e.g. vendor details) shown between the header and preferences. */
  children?: ReactNode;
  links?: { label: string; icon: string; to: string }[];
  /** Title for the collapsible `children` section (closed by default). */
  sectionTitle?: string;
};

const photoKey = (email?: string | null, name?: string) => `bpp.avatar.${(email || name || "user").toLowerCase()}`;
function readPhoto(key: string) { try { return localStorage.getItem(key) || ""; } catch { return ""; } }
/** Resize to a small square JPEG so it fits in localStorage. */
function toSquare(file: File, size = 160): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const side = Math.min(img.width, img.height);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}
function Avatar({ src, size }: { src: string; size: "sm" | "lg" }) {
  return (
    <span className={`um-avatar ${size}`}>
      {src ? <img src={src} alt="" /> : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.5" r="4.2" /><path d="M3.8 22c.6-4.6 4-7.2 8.2-7.2s7.6 2.6 8.2 7.2z" /></svg>}
    </span>
  );
}

export function UserMenu({ name, email, role, onLogout, onOpen, children, links = [], sectionTitle = "Details" }: Props) {
  const [open, setOpen] = useState(false);
  const [sectionOpen, setSectionOpen] = useState(false);
  const [size, setSize] = useState(getTextSize());
  const pk = photoKey(email, name);
  const [photo, setPhoto] = useState(() => readPhoto(pk));
  const fileRef = useRef<HTMLInputElement>(null);
  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    try { const data = await toSquare(file); setPhoto(data); try { localStorage.setItem(pk, data); } catch { /* ignore */ } } catch { /* ignore */ }
  };
  const ref = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const openMenu = () => { window.clearTimeout(closeTimer.current); if (!open) { setOpen(true); setSectionOpen(false); onOpen?.(); } };
  const closeSoon = () => { window.clearTimeout(closeTimer.current); closeTimer.current = window.setTimeout(() => setOpen(false), 250); };
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <div className="um" ref={ref} onMouseEnter={openMenu} onMouseLeave={closeSoon}>
      <button type="button" className={`um-trigger ${open ? "open" : ""}`} aria-expanded={open} aria-label="Account menu"
        onClick={() => { const next = !open; setOpen(next); if (next) { setSectionOpen(false); onOpen?.(); } }}>
        <Avatar src={photo} size="sm" />
        <span className="um-name">{name}</span>
        <span className="um-chev" style={{ display: "inline-flex" }}><Icon name="chevron-down" size={15} /></span>
      </button>
      {open && (
        <div className="um-pop" role="menu">
          <div className="um-head">
            <span className="um-photo">
              <Avatar src={photo} size="lg" />
              <button type="button" className="um-edit" aria-label="Change Profile Photo" title="Change Profile Photo" onClick={() => fileRef.current?.click()}><Icon name="edit" size={13} /></button>
              {photo && <button type="button" className="um-remove" aria-label="Remove Profile Photo" title="Remove Profile Photo" onClick={() => { setPhoto(""); try { localStorage.removeItem(pk); } catch { /* ignore */ } }}><Icon name="x" size={12} /></button>}
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPick} />
            </span>
            <div>
              <strong>{name}</strong>
              {email && <small className="no-initcap">{email}</small>}
              <span className="um-badge"><i />Signed In</span>
            </div>
          </div>
          {children && (
            <div className="um-section">
              <button type="button" className={`um-collapse${sectionOpen ? " open" : ""}`} aria-expanded={sectionOpen} onClick={() => setSectionOpen((v) => !v)}>
                <span className="um-label">{sectionTitle}</span>
                <Icon name="chevron-down" size={16} />
              </button>
              <div className={`um-collapse-body${sectionOpen ? " open" : ""}`}><div>{children}</div></div>
            </div>
          )}
          <div className="um-section">
            <p className="um-label">Preferences</p>
            <div className="um-row">
              <span><Icon name="type" size={17} /> Text Size</span>
              <div className="um-sizes">
                {TEXT_SIZES.map((s) => (
                  <button key={s.key} type="button" className={size === s.key ? "on" : ""} onClick={() => { setSize(s.key); applyTextSize(s.key); }}>{s.key}</button>
                ))}
              </div>
            </div>
            {links.map((l) => (
              <button key={l.to} type="button" className="um-link" onClick={() => { setOpen(false); navigate(l.to); }}>
                <Icon name={l.icon} size={17} /> {l.label}
              </button>
            ))}
          </div>
          <button type="button" className="um-signout" onClick={() => { setOpen(false); onLogout(); }}>
            <Icon name="logout" size={17} /> Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
