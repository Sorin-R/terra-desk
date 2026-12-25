import { useQuery } from '@tanstack/react-query'
import { directoryQuery } from './startup.ts'

export function useDirectory() {
  return useQuery({ ...directoryQuery, staleTime: 15000, refetchInterval: 60000 })
}
