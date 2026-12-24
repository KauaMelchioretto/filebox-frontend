import { useCallback, useState } from 'react'
import { Invites } from '../admin/Invites'
import { Users } from '../admin/Users'

export function AdminPage() {
  const [revision, setRevision] = useState(0)
  const onDeletion = useCallback(() => setRevision((n) => n + 1), [])
  return (
    <>
      <h1>Administração</h1>
      <Invites revision={revision} />
      <Users onDeletion={onDeletion} />
    </>
  )
}
