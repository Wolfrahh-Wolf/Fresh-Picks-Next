"use client";

import { useEffect, useState, FormEvent } from "react";
import { useRouter } from "next/navigation";

/**
 * User profile page — shows profile data and edit form.
 *
 * GET /api/users/me to load, PATCH /api/users/me/patch to update.
 * Dark theme (bg #1E1E1E, accent #007ACC).
 * Bootstrap 5.3.2 classes.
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

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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
          setEditName(data.data.full_name);
          setEditEmail(data.data.email);
          setEditPhone(data.data.phone);
          setEditAddress(data.data.address);
        } else {
          router.replace("/login/user");
        }
      } catch {
        router.replace("/login/user");
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, [router]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const res = await fetch("/api/users/me/patch", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: editName,
          email: editEmail,
          phone: editPhone,
          address: editAddress,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setSuccess("Profile updated");
        setEditing(false);
        // Refresh profile
        const res2 = await fetch("/api/users/me");
        const data2 = await res2.json();
        if (data2.status === "SUCCESS" && data2.data) {
          setProfile(data2.data);
        }
      } else {
        setError(data.message || "Update failed");
      }
    } catch {
      setError("Network error");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="d-flex align-items-center justify-content-center min-vh-100" style={{ backgroundColor: "#1E1E1E" }}>
        <div className="spinner-border text-primary" role="status" style={{ color: "#007acc" }}>
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (!profile) return null;

  return (
    <div style={{ backgroundColor: "#1E1E1E", minHeight: "100vh", paddingTop: "2rem" }}>
      <div className="container" style={{ maxWidth: "600px" }}>
        {error && (
          <div className="alert alert-danger py-2" role="alert" style={{ fontSize: "0.875rem" }}>{error}</div>
        )}
        {success && (
          <div className="alert alert-success py-2" role="alert" style={{ fontSize: "0.875rem" }}>{success}</div>
        )}

        <h2 className="mb-4" style={{ color: "#007acc" }}>Profile</h2>

        {!editing ? (
          <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
            <div className="card-body">
              <div className="mb-3">
                <span className="text-muted d-block">Username:</span>
                <span style={{ color: "#ffffff" }}>{profile.username}</span>
              </div>
              <div className="mb-3">
                <span className="text-muted d-block">Full Name:</span>
                <span style={{ color: "#ffffff" }}>{profile.full_name}</span>
              </div>
              <div className="mb-3">
                <span className="text-muted d-block">Email:</span>
                <span style={{ color: "#ffffff" }}>{profile.email}</span>
              </div>
              <div className="mb-3">
                <span className="text-muted d-block">Phone:</span>
                <span style={{ color: "#ffffff" }}>{profile.phone}</span>
              </div>
              <div className="mb-3">
                <span className="text-muted d-block">Address:</span>
                <span style={{ color: "#ffffff" }}>{profile.address}</span>
              </div>
              <button className="btn" style={{ backgroundColor: "#007acc", color: "#ffffff" }} onClick={() => setEditing(true)}>
                Edit Profile
              </button>
            </div>
          </div>
        ) : (
          <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
            <div className="card-body">
              <h5 className="mb-3" style={{ color: "#007acc" }}>Edit Profile</h5>
              <form onSubmit={handleSave}>
                <div className="mb-3">
                  <label htmlFor="edit-name" className="form-label" style={{ color: "#ffffff" }}>Full Name</label>
                  <input id="edit-name" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={editName} onChange={(e) => setEditName(e.target.value)} required />
                </div>
                <div className="mb-3">
                  <label htmlFor="edit-email" className="form-label" style={{ color: "#ffffff" }}>Email</label>
                  <input id="edit-email" type="email" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={editEmail} onChange={(e) => setEditEmail(e.target.value)} required />
                </div>
                <div className="mb-3">
                  <label htmlFor="edit-phone" className="form-label" style={{ color: "#ffffff" }}>Phone</label>
                  <input id="edit-phone" type="tel" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={editPhone} onChange={(e) => setEditPhone(e.target.value)} required />
                </div>
                <div className="mb-3">
                  <label htmlFor="edit-address" className="form-label" style={{ color: "#ffffff" }}>Address</label>
                  <input id="edit-address" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={editAddress} onChange={(e) => setEditAddress(e.target.value)} required />
                </div>
                <div className="d-flex gap-2">
                  <button type="submit" className="btn" style={{ backgroundColor: "#007acc", color: "#ffffff" }} disabled={saving}>
                    {saving ? "Saving..." : "Save"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Quick actions */}
        <div className="mt-4">
          <a href="/dashboard" className="btn btn-outline-light me-2" style={{ borderColor: "#3e3e42" }}>
            Back to Dashboard
          </a>
          <a href="/settings/security" className="btn btn-outline-light" style={{ borderColor: "#3e3e42" }}>
            Security Settings
          </a>
        </div>
      </div>
    </div>
  );
}
