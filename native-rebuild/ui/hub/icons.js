const paths={code:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M7 10h10m-10 4h10',user:'M20 21v-2a8 6 0 0 0-16 0v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',bag:'M4 7h16l1 14H3zM9 8V6a3 3 0 0 1 6 0v2',search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',plus:'M5 12h14M12 5v14',down:'M12 3v12l-5-5m5 5 5-5M4 16v5h16v-5',close:'M5 5l14 14M5 19 19 5',go:'m9 5 7 7-7 7',copy:'M8 8h13v13H8zM4 16H3V3h13v1',check:'M4 12l5 5 11-11',skin:'M8 3Q12 9 16 3l6 4-3 5-2-1v10H7V11l-2 1-3-5z',box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',desk:'M2 4h20v13H2zM8 21h8m-4-4v4',undo:'M3 12l5-5m-5 5 5 5M3 12h12q6 0 6 6',info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.5',share:'M12 15V2m-5 5 5-5 5 5M5 10H3v11h18V10h-2',star:'m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'}
export const icon=k=>k?`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`:''
  Object.assign(paths, {
    film:'M3 6h12v12H3zM15 10l6-3v10l-6-3',
    signout:'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
    compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
    pen:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4M12 21h9',
    book:'M5 4q0-2 2-2h10q2 0 2 2v17l-7-4-7 4z',
    bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2V1',
    back:'M15 5l-7 7 7 7', people:'M2 20v-2q0-5 7-5t7 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7m1 3q4 0 4 6',
    picture:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
    flag:'M5 22V3c6-4 9 5 15 0v11c-6 4-9-5-15 0'
  })
paths.settings='M9 4l1-2h4l1 2 3 1 2 3-1 3v2l1 3-2 3-3 1-1 2h-4l-1-2-3-1-2-3 1-3v-2L4 8l2-3zM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
