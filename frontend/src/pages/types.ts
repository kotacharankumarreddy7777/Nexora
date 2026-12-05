import React, { useEffect } from 'react';
export type Notify = (s: string) => void;
export function useTitle(title: string) {
  useEffect(() => { document.title = title; return () => { document.title = 'NEXORA · Development Workspace'; }; }, [title]);
}
