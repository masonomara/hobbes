'use client'

import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'

type BackButtonContextType = {
  onBack: (() => void) | null
  setOnBack: (fn: (() => void) | null) => void
}

const BackButtonContext = createContext<BackButtonContextType>({
  onBack: null,
  setOnBack: () => {},
})

export function BackButtonProvider({ children }: { children: ReactNode }) {
  const [onBack, setOnBackState] = useState<(() => void) | null>(null)
  const setOnBack = useCallback((fn: (() => void) | null) => {
    setOnBackState(fn ? () => fn : null)
  }, [])
  return (
    <BackButtonContext.Provider value={{ onBack, setOnBack }}>
      {children}
    </BackButtonContext.Provider>
  )
}

export function useBackButton() {
  return useContext(BackButtonContext)
}
