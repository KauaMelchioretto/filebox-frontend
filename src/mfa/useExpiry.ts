import { useEffect, useEffectEvent, useState } from 'react'

/** Avisa quando o prazo de uma etapa acaba. Com um pedido em curso, quem decide é a resposta. */
export function useExpiry(seconds: number, busy: boolean, onExpire: () => void) {
  const [timedOut, setTimedOut] = useState(false)
  const expire = useEffectEvent(onExpire)

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), seconds * 1000)
    return () => clearTimeout(timer)
  }, [seconds])

  const expired = timedOut && !busy
  useEffect(() => {
    if (expired) expire()
  }, [expired])
}
