/** Header console fetches send so previews and editing never count as display presence. */
export const OPERATOR_REQUEST_HEADER = 'x-mural-operator-request'

export function isOperatorRequest(request: Request): boolean {
  return request.headers.get(OPERATOR_REQUEST_HEADER) === '1'
}
