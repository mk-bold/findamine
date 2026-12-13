"use client";

import { useEffect, useState } from "react";
import { TEAM_QUEST_ROLES, type TeamQuestRole } from "@/lib/teams/quest-roles";
import { postJson } from "@/app/login/auth-client";

interface TeamRolePickerProps {
  teamId: string;
  viewerId: string;
  members: Array<{ user_id: string; users: { id: string; display_name: string | null } | null }>;
}

interface RoleState {
  enabled: true;
  quest_roles: Record<string, TeamQuestRole>;
  can_assign_others: boolean;
}

export function TeamRolePicker({ teamId, viewerId, members }: TeamRolePickerProps) {
  const [state, setState] = useState<RoleState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/teams/${teamId}/quest-role`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { enabled?: boolean; quest_roles?: Record<string, TeamQuestRole>; can_assign_others?: boolean } | null) => {
        if (!cancelled && data?.enabled) {
          setState({
            enabled: true,
            quest_roles: data.quest_roles ?? {},
            can_assign_others: Boolean(data.can_assign_others),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  if (!state) return null;

  const myRole = state.quest_roles[viewerId] ?? null;

  async function chooseRole(nextRole: TeamQuestRole | null) {
    if (saving) return;
    setSaving(true);
    setError("");
    const res = await postJson(
      `/api/v1/teams/${teamId}/quest-role`,
      { quest_role: nextRole },
      "Couldn't update your team role. Please try again."
    );
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const payload = res.data as { quest_roles?: Record<string, TeamQuestRole> };
    setState((prev) => (prev ? { ...prev, quest_roles: payload.quest_roles ?? prev.quest_roles } : prev));
  }

  return (
    <div className="mt-4 border-t border-themed-border pt-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-themed-text">Team roles (optional)</h3>
        <p className="text-xs text-themed-muted mt-0.5">
          Pick a role to help split up the work. Anyone on your team can still view clues and help solve.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-[var(--color-error)]">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {TEAM_QUEST_ROLES.map((r) => {
          const active = myRole === r.id;
          const holders = members
            .filter((m) => state.quest_roles[m.user_id] === r.id)
            .map((m) => (m.user_id === viewerId ? "You" : m.users?.display_name || "Explorer"));
          return (
            <button
              key={r.id}
              type="button"
              disabled={saving}
              aria-pressed={active}
              onClick={() => chooseRole(active ? null : r.id)}
              className={`min-h-11 rounded-lg border p-3 text-left transition-colors disabled:opacity-50 ${
                active
                  ? "border-brand bg-brand/10"
                  : "border-themed-border bg-surface hover:bg-themed-bg"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-themed-text">{r.label}</span>
                {holders.length > 0 && (
                  <span className="text-xs text-themed-muted">{holders.join(", ")}</span>
                )}
              </div>
              <p className="mt-1 text-xs text-themed-muted">{r.description}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
