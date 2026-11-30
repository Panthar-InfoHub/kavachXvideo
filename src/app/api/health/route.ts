import { NextResponse } from 'next/server';

/**
 * Lightweight liveness probe for Render's health check and external keep-alive
 * pings. Deliberately touches no database or queue: it is hit every few minutes,
 * and each ping would otherwise spend MongoDB/Redis operations for nothing.
 * Route Handlers are not cached by default, so every request reaches the server.
 */
export function GET() {
  return NextResponse.json(
    { status: 'ok', uptime_seconds: Math.round(process.uptime()), timestamp: new Date().toISOString() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export function HEAD() {
  return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
