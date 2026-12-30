"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_STUDY_AMBIENCE,
  parseStudyAmbienceMode,
  STUDY_AMBIENCE_STORAGE_KEY,
  type StudyAmbienceMode,
} from "@/lib/study-ambience";

interface StudyAmbienceContextValue {
  mode: StudyAmbienceMode;
  setMode: (mode: StudyAmbienceMode) => void;
  mounted: boolean;
}

const StudyAmbienceContext = createContext<StudyAmbienceContextValue>({
  mode: DEFAULT_STUDY_AMBIENCE,
  setMode: () => {},
  mounted: false,
});

function readStoredAmbience(): StudyAmbienceMode {
  try {
    return parseStudyAmbienceMode(
      window.localStorage.getItem(STUDY_AMBIENCE_STORAGE_KEY),
      DEFAULT_STUDY_AMBIENCE,
    );
  } catch {
    return DEFAULT_STUDY_AMBIENCE;
  }
}

export function StudyAmbienceProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<StudyAmbienceMode>(
    DEFAULT_STUDY_AMBIENCE,
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const initial = readStoredAmbience();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate client-only localStorage preference after SSR mount
    setModeState(initial);
    setMounted(true);
    document.documentElement.dataset.ambience = initial;

    const onStorage = (event: StorageEvent) => {
      if (event.key !== STUDY_AMBIENCE_STORAGE_KEY) return;
      const next = parseStudyAmbienceMode(
        event.newValue,
        DEFAULT_STUDY_AMBIENCE,
      );
      setModeState(next);
      document.documentElement.dataset.ambience = next;
    };

    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setMode = useCallback((next: StudyAmbienceMode) => {
    setModeState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.ambience = next;
    }
    try {
      window.localStorage.setItem(STUDY_AMBIENCE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write failures (private browsing / quota)
    }
  }, []);

  const value = useMemo(
    () => ({ mode, setMode, mounted }),
    [mode, setMode, mounted],
  );

  return (
    <StudyAmbienceContext.Provider value={value}>
      {children}
    </StudyAmbienceContext.Provider>
  );
}

export function useStudyAmbience(): StudyAmbienceContextValue {
  return useContext(StudyAmbienceContext);
}
