import { Invites } from '../admin/Invites'
import { Users } from '../admin/Users'

export function AdminPage() {
  return (
    <>
      <h1>Administração</h1>
      <Invites />
      <Users />
    </>
  )
}
