/**
 * Persistent device-local preferences for AI Tutor study-context attachment.
 */
import { useEffect, useState, useCallback } from 'react';
import {
  DEFAULT_CONTEXT_SETTINGS,
  normalizeContextSettings,
  type AiContextSettings,
  type ContextTier,
} from './portalLogic';

const CONTEXT_SETTINGS_KEY = 'qmp_ai_tutor_context_v1';
const EVENT_NAME = 'qmp-ai-context-change';

export function loadAiContextSettings(): AiContextSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_CONTEXT_SETTINGS;
    const raw = localStorage.getItem(CONTEXT_SETTINGS_KEY);
    if (!raw) return DEFAULT_CONTEXT_SETTINGS;
    return normalizeContextSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_CONTEXT_SETTINGS;
  }
}

export function saveAiContextSettings(next: AiContextSettings): AiContextSettings {
  const normalized = normalizeContextSettings(next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONTEXT_SETTINGS_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(EVENT_NAME));
    }
  } catch { /* ignore storage quota errors */ }
  return normalized;
}

export function setAiContextTier(tier: ContextTier): AiContextSettings {
  return saveAiContextSettings({ ...loadAiContextSettings(), tier });
}

export function useAiContextSettings() {
  const [settings, setSettings] = useState<AiContextSettings>(loadAiContextSettings);

  useEffect(() => {
    const sync = () => setSettings(loadAiContextSettings());
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<AiContextSettings>) => {
    setSettings(prev => saveAiContextSettings({ ...prev, ...patch }));
  }, []);

  return { settings, updateSettings };
}
