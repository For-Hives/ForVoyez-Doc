// Health check for the deployment (Coolify runs it inside the container): the
// server answers, nothing else is checked. No page, no data, no version: the
// response says nothing about the server.
export const dynamic = 'force-dynamic'

export function GET() {
	return Response.json(
		{ status: 'ok' },
		{ headers: { 'Cache-Control': 'no-store' } }
	)
}
