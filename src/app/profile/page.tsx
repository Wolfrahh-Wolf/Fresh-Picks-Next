"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./profile.module.css";

/**
 * User profile page — legacy-faithful replica.
 *
 * Source: legacy-fresh-picks/templates/profile.html — markup L77-266,
 * responsive <style> L4-71 (ported to ./profile.module.css), load JS
 * L289-323, inline-edit JS L328-480. Structural classes (.profile-field,
 * .profile-field-label, .profile-field-value, .id-badge) are global
 * dark-theme.css §7b rules consumed as literals (B0-B4 convention).
 *
 * Editing model: OQ-10 Option A (user-ruled 2026-12-25) — legacy
 * per-field inline editing restored (pencil button → inline input +
 * Save/Cancel + status text), replacing Next's whole-form toggle (D-10).
 *
 * Recorded deviations from legacy:
 * 1. PATCH endpoint: legacy PATCHed /api/users/me {field, value}
 *    (profile.html:399-402,440-443). The Next /api/users/me route is
 *    GET-only; the EXISTING /api/users/me/patch route accepts partial
 *    single-field objects, so each save sends {[field]: value} there —
 *    same per-field effect, zero server changes (src/app/api/** frozen).
 * 2. 401/404 → router.replace("/login/user") (Next session semantics;
 *    same treatment as the dashboard). Other load failures render the
 *    legacy #profileError panel verbatim (profile.html:253-264).
 * 3. Legacy toggled #profileLoader/#profileContent/#profileError via
 *    classList d-none; React conditional rendering — identical visible
 *    result.
 * 4. The legacy quirk where editing an empty field pre-fills "-" is kept
 *    verbatim (startEdit reads the rendered display text,
 *    profile.html:330-331).
 * 5. Address draft fallback: legacy destructures _addrParts without a
 *    fallback, so an address with fewer than 4 parts renders the literal
 *    "undefined" in an input (profile.html:355,360-369); React uses ""
 *    instead — invisible for well-formed 4-part CSV addresses.
 * 6. Post-save edit-button title: legacy rebuilds with title="Edit"
 *    (profile.html:412); the specific legacy titles ("Edit Full Name"
 *    etc.) are kept — invisible attribute, a11y-positive.
 * 7. D-12: hardcoded hex tokenized (#fff → var(--text-bright) on the
 *    save button and Go to Security); legacy-only rgba literals kept
 *    with comments (pencil hover 33,150,243 / security card
 *    244,71,71) in ./profile.module.css.
 * 8. The Back to Home card's inline `border: 1px solid
 *    var(--border-color) !important` (profile.html:223) is omitted —
 *    identical to the global .card border rule (B4 Sign Out card
 *    precedent; same computed result).
 * 9. "Could not connect to server. Is Flask running?" kept verbatim
 *    (legacy backend reference; parity mandate — same treatment as B4's
 *    "End your current admin session." copy quirk).
 * 10. E2E coupling (recorded for tester / B9): Option A removes the
 *     form-toggle UX the specs assert — profile.spec.ts tests 1-5
 *     (colon-suffixed labels, "Edit Profile" button/heading,
 *     "Back to Dashboard", "Security Settings" link names) and
 *     auth.spec.ts "should navigate to the profile page" (heading
 *     exact "Profile" vs legacy "My Profile") need tester updates
 *     before the B9 full suite. Tests are tester-owned; not touched
 *     here.
 */

interface UserProfile {
  user_id: string;
  username: string;
  full_name: string;
  email: string;
  phone: string;
  address: string;
  session_version: number;
}

/* Legacy editable fields (profile.html:124-170): User ID and Username
   are read-only per requirement (profile.html:110,118). */
const EDITABLE_FIELDS = [
  {
    key: "full_name",
    label: "Full Name",
    displayId: "pf-full-name",
    rowId: "row-full_name",
    title: "Edit Full Name",
  },
  {
    key: "email",
    label: "Email",
    displayId: "pf-email",
    rowId: "row-email",
    title: "Edit Email",
  },
  {
    key: "phone",
    label: "Phone Number",
    displayId: "pf-phone",
    rowId: "row-phone",
    title: "Edit Phone",
  },
] as const;

type EditableField = (typeof EDITABLE_FIELDS)[number]["key"];

/* Legacy input types (profile.html:129,141,153). */
const FIELD_INPUT_TYPE: Record<EditableField, string> = {
  full_name: "text",
  email: "email",
  phone: "tel",
};

/* Legacy address parts are kept in memory after load (profile.html:326). */
const EMPTY_ADDR_PARTS = ["", "", "", ""];

interface AddrDraft {
  door: string;
  street: string;
  area: string;
  pin: string;
}

interface SaveStatus {
  text: string;
  color: string;
}

/* Legacy display fallback (profile.html:297-301). */
function splitAddress(address: string | undefined): string[] {
  return (address || "").split(",").map((p) => p.trim());
}

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [addrParts, setAddrParts] = useState<string[]>(EMPTY_ADDR_PARTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  /* Inline-edit state (legacy: startEdit/startAddressEdit L329-386) */
  const [editingField, setEditingField] = useState<EditableField | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editingAddress, setEditingAddress] = useState(false);
  const [addrDraft, setAddrDraft] = useState<AddrDraft>({
    door: "",
    street: "",
    area: "",
    pin: "",
  });
  const [status, setStatus] = useState<SaveStatus | null>(null);

  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await fetch("/api/users/me");
        if (res.status === 401 || res.status === 404) {
          router.replace("/login/user");
          return;
        }
        const data = await res.json();
        if (data.status === "SUCCESS" && data.data) {
          setProfile(data.data);
          setAddrParts(splitAddress(data.data.address));
        } else {
          setError(data.message || "Failed to load profile data.");
        }
      } catch {
        // Deviation 9: legacy copy kept verbatim (profile.html:321).
        setError("Could not connect to server. Is Flask running?");
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, [router]);

  /* Legacy focuses the input when the editor opens (profile.html:346). */
  useEffect(() => {
    if (editingField) editInputRef.current?.focus();
  }, [editingField]);

  const startEdit = (field: EditableField) => {
    // Deviation 4: legacy reads the rendered display text (value || "-").
    setEditValue(profile?.[field] || "-");
    setEditingField(field);
    setStatus(null);
  };

  const cancelEdit = () => {
    setEditingField(null);
    setStatus(null);
  };

  const saveField = async (field: EditableField) => {
    const val = editValue.trim();
    if (!val) {
      setStatus({ text: "Cannot be empty", color: "var(--danger)" });
      return;
    }

    setStatus({ text: "Saving…", color: "var(--text-muted)" });

    try {
      const res = await fetch("/api/users/me/patch", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // Deviation 1: single-field object via the existing patch route.
        body: JSON.stringify({ [field]: val }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setProfile((prev) => {
          if (!prev) return prev;
          const next = { ...prev };
          next[field] = val;
          return next;
        });
        setEditingField(null);
        setStatus(null);
      } else {
        setStatus({ text: data.message || "Error", color: "var(--danger)" });
      }
    } catch {
      setStatus({ text: "Server error", color: "var(--danger)" });
    }
  };

  const startAddressEdit = () => {
    // Deviation 5: "" fallback instead of legacy's "undefined" string.
    const [door = "", street = "", area = "", pin = ""] = addrParts;
    setAddrDraft({ door, street, area, pin });
    setEditingAddress(true);
    setStatus(null);
  };

  const cancelAddressEdit = () => {
    setEditingAddress(false);
    setStatus(null);
  };

  /* Legacy strips commas from address sub-fields on input
     (profile.html:381-385). */
  const setAddrPart =
    (part: keyof AddrDraft) => (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value.replace(/,/g, "");
      setAddrDraft((prev) => ({ ...prev, [part]: value }));
    };

  const saveAddress = async () => {
    const { door, street, area, pin } = addrDraft;
    if (!door || !street || !area || !pin) {
      setStatus({ text: "All parts required", color: "var(--danger)" });
      return;
    }

    setStatus({ text: "Saving…", color: "var(--text-muted)" });
    const combined = `${door},${street},${area},${pin}`;

    try {
      const res = await fetch("/api/users/me/patch", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: combined }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setAddrParts([door, street, area, pin].map((p) => p.trim()));
        setEditingAddress(false);
        setStatus(null);
      } else {
        setStatus({ text: data.message || "Error", color: "var(--danger)" });
      }
    } catch {
      setStatus({ text: "Server error", color: "var(--danger)" });
    }
  };

  const statusStyle = status ? { color: status.color } : undefined;

  return (
    <div className={`container py-4 ${styles["profile-root"]}`}>
      {/* ── Page heading (legacy L80-90) ── */}
      <div className="d-flex align-items-center mb-4">
        <Link href="/dashboard" className="btn btn-secondary btn-sm me-3">
          <i className="bi bi-arrow-left"></i>
        </Link>
        <div>
          <h3 className="mb-0 text-bright">
            <i
              className="bi bi-person-circle me-2"
              style={{ color: "var(--accent)" }}
            ></i>
            My Profile
          </h3>
          <p className="text-muted mb-0" style={{ fontSize: "0.85rem" }}>
            View and manage your account details.
          </p>
        </div>
      </div>

      {loading ? (
        /* ── Loading indicator (legacy L93-96) ── */
        <div id="profileLoader" className="text-center py-4">
          <div
            className="spinner-sm"
            style={{ width: "2rem", height: "2rem", borderWidth: "3px" }}
          ></div>
          <p className="text-muted mt-2">Loading profile...</p>
        </div>
      ) : error ? (
        /* ── Error state (legacy L253-264) ── */
        <div id="profileError">
          <div className="alert alert-danger">
            <i className="bi bi-x-circle me-2"></i>
            <strong>Could not load profile.</strong>
            {/* Legacy prepends a space (profile.html:488) */}
            <span id="profileErrorMsg">{` ${error}`}</span>
            <div className="mt-2">
              <Link href="/dashboard" className="btn btn-secondary btn-sm">
                <i className="bi bi-arrow-left me-1"></i>Back to Home
              </Link>
            </div>
          </div>
        </div>
      ) : (
        /* ── Main content (legacy L99-250) ── */
        <div id="profileContent">
          <div className="row g-4">
            {/* ── Personal Information card (legacy L103-174) ── */}
            <div className="col-lg-6">
              <div className="card h-100">
                <div className="card-header">
                  <i className="bi bi-person-badge me-2"></i>Personal
                  Information
                </div>
                <div className="card-body">
                  {/* User ID — read-only, never editable (legacy L110-116) */}
                  <div className="profile-field">
                    <span className="profile-field-label">User ID</span>
                    <span className="profile-field-value">
                      <span className="id-badge" id="pf-user-id">
                        {profile?.user_id || "-"}
                      </span>
                    </span>
                  </div>

                  {/* Username — read-only per requirement (legacy L118-122) */}
                  <div className="profile-field">
                    <span className="profile-field-label">Username</span>
                    <span className="profile-field-value" id="pf-username">
                      {profile?.username || "-"}
                    </span>
                  </div>

                  {/* Editable fields (legacy L124-158) */}
                  {EDITABLE_FIELDS.map(
                    ({ key, label, displayId, rowId, title }) => (
                      <div className="profile-field" id={rowId} key={key}>
                        <span className="profile-field-label">{label}</span>
                        <span className="profile-field-value d-flex align-items-center gap-2">
                          {editingField === key ? (
                            <div
                              className={styles["pf-inline-edit"]}
                              id={`edit-${key}`}
                            >
                              <input
                                type={FIELD_INPUT_TYPE[key]}
                                id={`inp-${key}`}
                                value={editValue}
                                autoComplete="off"
                                ref={editInputRef}
                                onChange={(e) => setEditValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") void saveField(key);
                                }}
                              />
                              <button
                                type="button"
                                className={styles["pf-save-btn"]}
                                onClick={() => void saveField(key)}
                              >
                                <i className="bi bi-check-lg"></i> Save
                              </button>
                              <button
                                type="button"
                                className={styles["pf-cancel-btn"]}
                                onClick={cancelEdit}
                              >
                                Cancel
                              </button>
                              <span
                                className={styles["pf-save-status"]}
                                id={`status-${key}`}
                                style={statusStyle}
                              >
                                {status?.text ?? ""}
                              </span>
                            </div>
                          ) : (
                            <>
                              <span id={displayId}>
                                {profile?.[key] || "-"}
                              </span>
                              <button
                                type="button"
                                className={styles["pf-edit-btn"]}
                                title={title}
                                onClick={() => startEdit(key)}
                              >
                                <i className="bi bi-pencil-fill"></i>
                              </button>
                            </>
                          )}
                        </span>
                      </div>
                    )
                  )}

                  {/* Address — editable, 4 sub-fields inline (legacy L160-170,
                      editor L354-386) */}
                  <div className="profile-field" id="row-address">
                    <span className="profile-field-label">Address</span>
                    <span className="profile-field-value d-flex align-items-center gap-2">
                      {editingAddress ? (
                        <div
                          className={`${styles["pf-inline-edit"]} flex-column align-items-start`}
                          id="edit-address"
                          style={{ gap: "6px", width: "100%" }}
                        >
                          <div className="d-flex gap-2 w-100 flex-wrap">
                            <input
                              type="text"
                              id="inp-door"
                              value={addrDraft.door}
                              placeholder="Door No"
                              style={{ flex: 1, minWidth: "110px" }}
                              onChange={setAddrPart("door")}
                            />
                            <input
                              type="text"
                              id="inp-street"
                              value={addrDraft.street}
                              placeholder="Street"
                              style={{ flex: 2, minWidth: "140px" }}
                              onChange={setAddrPart("street")}
                            />
                          </div>
                          <div className="d-flex gap-2 w-100 flex-wrap">
                            <input
                              type="text"
                              id="inp-area"
                              value={addrDraft.area}
                              placeholder="Area"
                              style={{ flex: 2, minWidth: "140px" }}
                              onChange={setAddrPart("area")}
                            />
                            <input
                              type="text"
                              id="inp-pincode"
                              value={addrDraft.pin}
                              placeholder="PIN"
                              maxLength={6}
                              style={{ flex: 1, minWidth: "80px" }}
                              onChange={setAddrPart("pin")}
                            />
                          </div>
                          <div className="d-flex gap-2 align-items-center">
                            <button
                              type="button"
                              className={styles["pf-save-btn"]}
                              onClick={() => void saveAddress()}
                            >
                              <i className="bi bi-check-lg"></i> Save
                            </button>
                            <button
                              type="button"
                              className={styles["pf-cancel-btn"]}
                              onClick={cancelAddressEdit}
                            >
                              Cancel
                            </button>
                            <span
                              className={styles["pf-save-status"]}
                              id="status-address"
                              style={statusStyle}
                            >
                              {status?.text ?? ""}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <>
                          {/* Legacy joins parts with <br> via innerHTML
                              (profile.html:308-310); Fragments render the
                              identical DOM (text nodes + <br>). */}
                          <span id="pf-address">
                            {addrParts.map((part, i) => (
                              <Fragment key={i}>
                                {i > 0 && <br />}
                                {part}
                              </Fragment>
                            ))}
                          </span>
                          <button
                            type="button"
                            className={styles["pf-edit-btn"]}
                            title="Edit Address"
                            onClick={startAddressEdit}
                          >
                            <i className="bi bi-pencil-fill"></i>
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Security & Actions card (legacy L185-245) ── */}
            <div className="col-lg-6">
              <div className="card h-100">
                <div className="card-header">
                  <i className="bi bi-shield-lock me-2"></i>Security &amp;
                  Actions
                </div>
                <div className="card-body d-flex flex-column gap-3">
                  {/* Security settings card — red = security-critical action,
                      consistent with the brand guideline (legacy L192-220) */}
                  <div className={`card ${styles["security-card"]}`}>
                    <div className="card-body py-3">
                      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                        <div>
                          <div className="d-flex align-items-center gap-2 mb-1">
                            <i
                              className="bi bi-shield-lock-fill"
                              style={{
                                color: "var(--danger)",
                                fontSize: "1.2rem",
                              }}
                            ></i>
                            <strong className="text-bright">
                              Security Settings
                            </strong>
                          </div>
                          <p
                            className="text-muted mb-0"
                            style={{ fontSize: "0.82rem" }}
                          >
                            Change your password and manage account security.
                          </p>
                        </div>
                        <Link
                          href="/settings/security"
                          className="btn btn-sm"
                          style={{
                            background: "var(--danger)",
                            color: "var(--text-bright)", // D-12: legacy #fff
                            border: "none",
                            minWidth: "130px",
                            textAlign: "center",
                          }}
                        >
                          <i className="bi bi-arrow-right me-1"></i>Go to
                          Security
                        </Link>
                      </div>
                    </div>
                  </div>

                  {/* Back to Home card (legacy L222-242) — inline border
                      !important omitted (deviation 8) */}
                  <div className="card">
                    <div className="card-body py-3">
                      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                        <div>
                          <div className="d-flex align-items-center gap-2 mb-1">
                            <i
                              className="bi bi-house"
                              style={{
                                color: "var(--text-muted)",
                                fontSize: "1.2rem",
                              }}
                            ></i>
                            <strong className="text-bright">Dashboard</strong>
                          </div>
                          <p
                            className="text-muted mb-0"
                            style={{ fontSize: "0.82rem" }}
                          >
                            Return to your home screen.
                          </p>
                        </div>
                        <Link
                          href="/dashboard"
                          className="btn btn-secondary btn-sm"
                          style={{ minWidth: "130px", textAlign: "center" }}
                        >
                          <i className="bi bi-arrow-left me-1"></i>Back to Home
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
