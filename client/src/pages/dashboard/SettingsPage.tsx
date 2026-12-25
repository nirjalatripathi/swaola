import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "../../hooks/useAuth";
import { authService } from "../../services/auth.service";
import type { PreferredLanguage } from "../../types/api";

function SettingsPage() {
    const { user, updateUser, logout } = useAuth();
    const navigate = useNavigate();

    const [name, setName] = useState(user?.name ?? "");
    const [preferredLanguage, setPreferredLanguage] =
        useState<PreferredLanguage>(user?.preferredLanguage ?? "en");
    const [profileError, setProfileError] = useState("");
    const [profileSuccess, setProfileSuccess] = useState("");
    const [savingProfile, setSavingProfile] = useState(false);

    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [passwordError, setPasswordError] = useState("");
    const [savingPassword, setSavingPassword] = useState(false);

    const handleProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setProfileError("");
        setProfileSuccess("");

        const trimmedName = name.trim();
        if (trimmedName.length < 2 || trimmedName.length > 50) {
            setProfileError("Name must be between 2 and 50 characters.");
            return;
        }

        setSavingProfile(true);
        try {
            const response = await authService.updateProfile({
                name: trimmedName,
                preferredLanguage,
            });
            updateUser(response.user);
            setName(response.user.name);
            setPreferredLanguage(response.user.preferredLanguage);
            setProfileSuccess("Profile updated successfully.");
        } catch (err) {
            setProfileError(
                err instanceof Error
                    ? err.message
                    : "Failed to update profile."
            );
        } finally {
            setSavingProfile(false);
        }
    };

    const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setPasswordError("");

        if (newPassword.length < 8 || newPassword.length > 128) {
            setPasswordError(
                "New password must be between 8 and 128 characters."
            );
            return;
        }

        if (newPassword !== confirmPassword) {
            setPasswordError("New password confirmation does not match.");
            return;
        }

        setSavingPassword(true);
        try {
            await authService.changePassword({
                currentPassword,
                newPassword,
            });
            // Password changes increment tokenVersion on the server, invalidating existing JWTs.
            logout();
            navigate("/login", {
                replace: true,
                state: {
                    notice: "Password updated successfully. Please sign in again with your new password.",
                },
            });
        } catch (err) {
            setPasswordError(
                err instanceof Error
                    ? err.message
                    : "Failed to change password."
            );
        } finally {
            setSavingPassword(false);
        }
    };

    return (
        <div className="page-stack">
            <section className="section-header-card">
                <div>
                    <h3>Account Settings</h3>
                    <p>
                        Manage your profile details, preferred AI study
                        language, and password security.
                    </p>
                </div>
                {user && (
                    <div className="meta-pill-group">
                        <span className="status-badge status-neutral">
                            {user.email}
                        </span>
                        <span className="status-badge status-info">
                            Language:{" "}
                            {user.preferredLanguage === "ne"
                                ? "Nepali"
                                : "English"}
                        </span>
                    </div>
                )}
            </section>

            <div className="settings-grid">
                <section className="panel-card">
                    <h4>Profile Information</h4>
                    <p className="panel-subtitle">
                        Update your display name and preferred language
                        (English or Nepali).
                    </p>

                    <form
                        className="stacked-form"
                        onSubmit={handleProfileSubmit}
                    >
                        <div className="field-group">
                            <label htmlFor="settings-name">Full Name</label>
                            <input
                                id="settings-name"
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                minLength={2}
                                maxLength={50}
                                required
                            />
                        </div>

                        <div className="field-group">
                            <label htmlFor="settings-language">
                                Preferred Language
                            </label>
                            <select
                                id="settings-language"
                                value={preferredLanguage}
                                onChange={(e) =>
                                    setPreferredLanguage(
                                        e.target.value as PreferredLanguage
                                    )
                                }
                            >
                                <option value="en">English (en)</option>
                                <option value="ne">Nepali (ne)</option>
                            </select>
                        </div>

                        {profileError && (
                            <p className="feedback-error">{profileError}</p>
                        )}
                        {profileSuccess && (
                            <p className="feedback-success">{profileSuccess}</p>
                        )}

                        <button
                            type="submit"
                            className="primary-btn"
                            disabled={savingProfile}
                        >
                            {savingProfile ? "Saving..." : "Save Profile"}
                        </button>
                    </form>
                </section>

                <section className="panel-card">
                    <h4>Change Password</h4>
                    <p className="panel-subtitle">
                        For security, changing your password signs you out of
                        all active sessions.
                    </p>

                    <form
                        className="stacked-form"
                        onSubmit={handlePasswordSubmit}
                    >
                        <div className="field-group">
                            <label htmlFor="current-password">
                                Current Password
                            </label>
                            <input
                                id="current-password"
                                type="password"
                                value={currentPassword}
                                onChange={(e) =>
                                    setCurrentPassword(e.target.value)
                                }
                                required
                            />
                        </div>

                        <div className="field-group">
                            <label htmlFor="new-password">New Password</label>
                            <input
                                id="new-password"
                                type="password"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                minLength={8}
                                maxLength={128}
                                required
                            />
                        </div>

                        <div className="field-group">
                            <label htmlFor="confirm-password">
                                Confirm New Password
                            </label>
                            <input
                                id="confirm-password"
                                type="password"
                                value={confirmPassword}
                                onChange={(e) =>
                                    setConfirmPassword(e.target.value)
                                }
                                minLength={8}
                                maxLength={128}
                                required
                            />
                        </div>

                        {passwordError && (
                            <p className="feedback-error">{passwordError}</p>
                        )}

                        <button
                            type="submit"
                            className="primary-btn"
                            disabled={savingPassword}
                        >
                            {savingPassword
                                ? "Updating Password..."
                                : "Update Password"}
                        </button>
                    </form>
                </section>
            </div>
        </div>
    );
}

export default SettingsPage;
