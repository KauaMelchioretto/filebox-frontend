import { useEffect, useRef } from 'react'

/** Diz se a tela ainda está aberta quando uma resposta chega. */
export function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}
