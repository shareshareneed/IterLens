"""Token authentication for the UI, API, docs and live event stream."""

import hashlib
import hmac
import re
import secrets

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

from ..runtime import Monitor


def install(app: FastAPI, monitor: Monitor):
    def authorized(request):
        token = monitor.config.auth_token
        if not token:
            return True
        bearer = request.headers.get('authorization', '')
        if bearer.startswith('Bearer ') and secrets.compare_digest(bearer[7:].encode(), token.encode()):
            return True
        expected = _session(token)
        return secrets.compare_digest(request.cookies.get('tm_session', '').encode(), expected.encode())

    @app.middleware('http')
    async def authentication(request, call_next):
        if request.url.path not in ('/login', '/api/login') and not authorized(request):
            if request.url.path.startswith('/api/'):
                return JSONResponse({'detail': 'Authentication required'}, status_code=401)
            return RedirectResponse('/login', status_code=303)
        response = await call_next(request)
        path = request.url.path
        if path in ('/', '/index.html', '/guide') or path.startswith('/guide/'):
            response.headers['Cache-Control'] = 'no-cache'
        elif response.status_code == 200 and re.fullmatch(
            r'/assets/[\w.-]+-[\w-]{8}\.(?:js|css|woff2)', path
        ):
            response.headers['Cache-Control'] = 'private, max-age=31536000, immutable'
        return response

    @app.get('/login', response_class=HTMLResponse)
    async def login_page():
        return HTMLResponse("""<!doctype html><meta charset="utf-8"><title>IterLens · 迭镜</title>
        <h1>IterLens · 迭镜</h1><form id="login"><label>Token <input name="token" type="password" required autocomplete="current-password"></label><button>登录</button></form><p id="error"></p>
        <script>document.querySelector('form').onsubmit=async e=>{e.preventDefault();let r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:new FormData(e.target).get('token')})});if(r.ok)location.replace('/');else document.querySelector('#error').textContent='Token错误';}</script>""")

    @app.post('/api/login')
    async def login(request: Request):
        try:
            supplied = (await request.json()).get('token', '')
        except (ValueError, AttributeError):
            supplied = ''
        if monitor.config.auth_token and (
            not isinstance(supplied, str)
            or not secrets.compare_digest(supplied.encode(), monitor.config.auth_token.encode())
        ):
            raise HTTPException(401, 'Invalid token')
        response = JSONResponse({'ok': True})
        if monitor.config.auth_token:
            signature = _session(monitor.config.auth_token)
            response.set_cookie(
                'tm_session',
                signature,
                httponly=True,
                samesite='strict',
                secure=request.url.scheme == 'https',
            )
        return response


def _session(token):
    # Keep the existing cookie signature valid across the rename.
    return hmac.new(token.encode(), b'training-monitor-session', hashlib.sha256).hexdigest()
