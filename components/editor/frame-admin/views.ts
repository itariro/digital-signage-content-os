export type FrameAdminView = 'dashboard' | 'frames' | 'conflicts' | 'audit'

export type FrameAdminSubView = Exclude<FrameAdminView, 'dashboard'>
