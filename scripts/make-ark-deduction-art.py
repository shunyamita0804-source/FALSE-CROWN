"""Original, replaceable prototype art. Geometry matches ark_deduction_layout.ts."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import math
root = Path(__file__).resolve().parents[1]
out = root / 'public/assets/ui/v11/quest'
out.mkdir(parents=True, exist_ok=True)
colors = {'citizen':'#7fc5ba','inspector':'#80b9ed','spreader':'#e28b8b','insider':'#c4a0dd'}
for role, color in colors.items():
    motif = {'citizen':'<path d="M150 234v70m-28-28 28 28 28-28"/>', 'inspector':'<circle cx="145" cy="260" r="28"/><path d="m165 280 26 27"/>', 'spreader':'<circle cx="150" cy="268" r="25"/>'+''.join(f'<path d="M{150+math.cos(i)*28:.1f} {268+math.sin(i)*28:.1f}l{math.cos(i)*15:.1f} {math.sin(i)*15:.1f}"/>' for i in range(8)), 'insider':'<path d="M110 250q40-30 80 0v30q-40 34-80 0z"/><path d="m124 261 14 4m24 0 14-4"/>'}[role]
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400"><defs><radialGradient id="bg"><stop stop-color="{color}" stop-opacity=".5"/><stop offset="1" stop-color="#10202c"/></radialGradient><linearGradient id="coat" x2="1" y2="1"><stop stop-color="{color}"/><stop offset="1" stop-color="#172738"/></linearGradient></defs><rect width="300" height="400" fill="url(#bg)"/><g fill="none" stroke="{color}" opacity=".16"><circle cx="150" cy="180" r="125"/><circle cx="150" cy="180" r="105"/><path d="M20 180h260M150 25v330"/></g><path d="M45 400V296q8-76 105-81 98 5 105 81v104" fill="url(#coat)"/><path d="m111 223 39 45 39-45-39 112z" fill="#112231"/><path d="M130 193h40v42l-20 24-20-24" fill="#c7ac94"/><ellipse cx="150" cy="143" rx="57" ry="73" fill="#d8c0a5"/><path d="M92 146q-14-104 59-104 77 5 58 105l-23-50q-33 24-72 4z" fill="#252d35"/><path d="m113 145 24-3m26 0 23 3" fill="none" stroke="#27313a" stroke-width="5"/><path d="M140 183q10 5 21 0" fill="none" stroke="#8a6c61" stroke-width="3"/><g stroke="{color}" stroke-width="5" fill="none" stroke-linecap="round">{motif}</g><path d="M17 20h45M17 20v45m266-45h-45m45 0v45M17 380h45m-45 0v-45m266 45h-45m45 0v-45" fill="none" stroke="#bda16f" stroke-width="2"/></svg>'''
    (out / f'ark2_{role}.svg').write_text(svg)
# Keep map geometry in sync with the current layout.
import runpy
runpy.run_path(str(root / 'scripts/make-ark-polish-map.py'), run_name='__main__')
print('4 provisional role illustrations generated')
