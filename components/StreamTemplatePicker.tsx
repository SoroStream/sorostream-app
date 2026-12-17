"use client";

import { useState, useEffect, useCallback } from "react";
import {
  BUILT_IN_TEMPLATES,
  findBuiltInTemplateByLabel,
  getSavedTemplates,
  saveTemplate,
  updateTemplate,
  deleteTemplate,
  templateToSeconds,
  type SavedTemplate,
} from "@/src/lib/streamTemplates";

interface StreamTemplatePickerProps {
  onSelect: (seconds: number, amount?: string, recipient?: string, token?: string, cliffDate?: string) => void;
  currentRecipient?: string;
  currentAmount?: string;
  currentDuration?: number;
  currentToken?: string;
  currentCliffDate?: string;
}

export default function StreamTemplatePicker({
  onSelect,
  currentRecipient,
  currentAmount,
  currentDuration,
  currentToken,
  currentCliffDate,
}: StreamTemplatePickerProps) {
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>([]);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveLabel, setSaveLabel] = useState("");
  const [saveDescription, setSaveDescription] = useState("");
  const [pendingDuplicate, setPendingDuplicate] = useState<SavedTemplate | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setSavedTemplates(getSavedTemplates());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const buildTemplatePayload = (): Omit<SavedTemplate, "id"> => {
    const label = saveLabel.trim();
    const days = currentDuration ? Math.floor(currentDuration / 86400) : 0;
    const hours = currentDuration ? Math.floor((currentDuration % 86400) / 3600) : 0;
    const minutes = currentDuration ? Math.floor((currentDuration % 3600) / 60) : 0;
    return {
      label,
      description: saveDescription.trim() || label,
      days,
      hours,
      minutes,
      suggestedAmount: currentAmount || undefined,
      recipient: currentRecipient || undefined,
      token: currentToken || undefined,
      cliffDate: currentCliffDate || undefined,
    };
  };

  const resetSaveForm = () => {
    setShowSaveForm(false);
    setSaveLabel("");
    setSaveDescription("");
    setPendingDuplicate(null);
    setSaveError(null);
  };

  const persistNewTemplate = (payload: Omit<SavedTemplate, "id">) => {
    try {
      const result = saveTemplate(payload);
      if (result) {
        resetSaveForm();
        refresh();
      } else {
        setSaveError("Failed to save template. You may have reached the maximum limit.");
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save template.");
    }
  };

  const handleSave = () => {
    if (!saveLabel.trim()) return;
    const payload = buildTemplatePayload();
    const builtIn = findBuiltInTemplateByLabel(payload.label);
    if (builtIn) {
      setSaveError(`"${builtIn.label}" is a built-in template. Choose a different name.`);
      return;
    }

    const normalizedLabel = payload.label.toLowerCase();
    const existing = savedTemplates.find(
      (template) => template.label.trim().toLowerCase() === normalizedLabel,
    );
    if (existing) {
      setPendingDuplicate(existing);
      setSaveError(null);
      return;
    }

    persistNewTemplate(payload);
  };

  const handleConfirmReplace = () => {
    if (!pendingDuplicate) return;
    const updated = updateTemplate(pendingDuplicate.id, buildTemplatePayload());
    if (updated) {
      resetSaveForm();
      refresh();
    } else {
      setSaveError("Failed to update template. Please try again.");
    }
  };

  const handleToggleSaveForm = () => {
    if (showSaveForm) {
      resetSaveForm();
    } else {
      setShowSaveForm(true);
    }
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    deleteTemplate(id);
    refresh();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-gray-200 text-sm font-medium">Quick Templates</p>
        {currentDuration && currentDuration > 0 && (
          <button
            type="button"
            onClick={handleToggleSaveForm}
            className="text-xs text-green-400 hover:text-green-300 transition-colors"
          >
            {showSaveForm ? "Cancel" : "+ Save as template"}
          </button>
        )}
      </div>

      {showSaveForm && (
        <div className="bg-gray-800/60 rounded-lg p-3 space-y-2 border border-gray-700">
          <input
            type="text"
            value={saveLabel}
            onChange={(e) => {
              setSaveLabel(e.target.value);
              setPendingDuplicate(null);
              setSaveError(null);
            }}
            placeholder="Template name (e.g. 4-year vesting)"
            className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-green-500"
          />
          <input
            type="text"
            value={saveDescription}
            onChange={(e) => setSaveDescription(e.target.value)}
            placeholder="Description (optional)"
            className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-green-500"
          />
          {pendingDuplicate ? (
            <div
              role="alert"
              className="rounded-lg border border-amber-600/50 bg-amber-900/20 p-3 space-y-2"
            >
              <p className="text-xs text-amber-200">
                A template named &quot;{pendingDuplicate.label}&quot; already exists. Replace it with the current settings?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleConfirmReplace}
                  className="flex-1 bg-amber-600 text-white text-sm py-1.5 rounded hover:bg-amber-700 transition-colors"
                >
                  Replace
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingDuplicate(null);
                    setSaveError(null);
                  }}
                  className="flex-1 border border-gray-600 text-gray-300 text-sm py-1.5 rounded hover:bg-gray-700 transition-colors"
                >
                  Keep existing
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleSave}
              disabled={!saveLabel.trim()}
              className="w-full bg-green-600 text-white text-sm py-1.5 rounded hover:bg-green-700 disabled:opacity-50 transition-colors"
            >
              Save Template
            </button>
          )}
          {saveError && (
            <p role="alert" className="text-xs text-red-400">
              {saveError}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {BUILT_IN_TEMPLATES.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => onSelect(t.days * 86400 + t.hours * 3600 + t.minutes * 60, t.suggestedAmount)}
            className="text-start bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 hover:border-green-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900"
          >
            <p className="text-white text-sm font-medium">{t.label}</p>
            <p className="text-gray-300 text-xs">{t.description}</p>
          </button>
        ))}
        {savedTemplates.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onSelect(templateToSeconds(t), t.suggestedAmount, t.recipient, t.token, t.cliffDate)}
            className="text-start bg-gray-800 border border-green-500/40 rounded-lg px-3 py-2 hover:border-green-500 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900"
          >
            <div className="flex items-center justify-between">
              <p className="text-white text-sm font-medium">{t.label}</p>
              <button
                onClick={(e) => handleDelete(e, t.id)}
                className="text-gray-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity text-xs p-0.5"
                aria-label={`Delete template ${t.label}`}
              >
                ✕
              </button>
            </div>
            <p className="text-gray-300 text-xs">{t.description}</p>
          </button>
        ))}
      </div>

      {savedTemplates.length === 0 && !showSaveForm && (
        <p className="text-gray-500 text-xs">
          Set a duration above then click &quot;+ Save as template&quot; to save your own.
        </p>
      )}
    </div>
  );
}
