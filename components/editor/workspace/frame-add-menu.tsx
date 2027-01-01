'use client'

import { ChevronDown, Monitor, MonitorPlay, Plus } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function FrameAddMenu({
  query,
  onQuery,
  onCreateVirtual,
  onEnrollPhysical,
  onCreateWall,
}: {
  query: string
  onQuery: (query: string) => void
  onCreateVirtual: () => void
  onEnrollPhysical: () => void
  onCreateWall: () => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Input
        type="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder="Search frames"
        aria-label="Search frames"
        className="h-10 min-w-0 flex-1 rounded-[min(var(--radius-md),12px)]"
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button type="button" variant="outline" size="sm" className="h-10 shrink-0 gap-1.5 px-3">
              <Plus className="size-3.5" aria-hidden />
              Add
              <ChevronDown className="size-3.5" aria-hidden />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Add to workspace</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onCreateVirtual}>
              <Plus aria-hidden />
              Add virtual frame
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onEnrollPhysical}>
              <Monitor aria-hidden />
              Enroll physical frame
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onCreateWall}>
              <MonitorPlay aria-hidden />
              Create video wall
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
