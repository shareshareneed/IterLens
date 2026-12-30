import { useEffect, useState } from 'react';
import { get } from '@/lib/api';
import { configureConfigHelp, type ConfigHelp } from '@/runs/config-help';
import { configureLanguage } from '@/lib/i18n';
import { setDuplicateSuffixes } from '@/lib/metrics';
import { setBoards } from '@/runs/presets';
import { configurePrivacy } from '@/lib/privacy';
import { configureExperiments } from '@/lib/run-history';
import { configureDefault } from '@/lib/theme';

export function usePreferences() {
  const [preferencesReady, setPreferencesReady] = useState(false);
  useEffect(() => {
    get<{
      default_theme?: Parameters<typeof configureDefault>[0];
      language?: 'zh' | 'en';
      privacy_default?: boolean;
      objectives?: Record<string, string>;
      experiment_prefixes?: string[];
      workspaces?: Record<string, string[]>;
      duplicate_suffixes?: string[];
      config_help?: Record<string, ConfigHelp>;
    }>('/api/ui-config')
      .then((value) => {
        configureExperiments(value);
        setBoards(value.workspaces || {});
        configureDefault(value.default_theme);
        configureLanguage(value.language);
        configurePrivacy(value.privacy_default);
        setDuplicateSuffixes(value.duplicate_suffixes);
        configureConfigHelp(value.config_help || {});
      })
      .catch(() => {
        configurePrivacy(true);
      })
      .finally(() => setPreferencesReady(true));
  }, []);
  return preferencesReady;
}
