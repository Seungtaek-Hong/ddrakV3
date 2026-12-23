import { rule } from 'graphql-shield'
import { AUTH_STATUS, Context } from '@server/apollo/types'
import { ERROR_CODES } from '@root/src/shared/types'
import { forbidden, getRequester } from './guards'

function checkAuthentication(ctx: Context): true | Error {
  switch (ctx.authStatus) {
    case AUTH_STATUS.AUTHENTICATED:
      return true
    case AUTH_STATUS.TOKEN_EXPIRED:
      return new Error(ERROR_CODES.AUTH_TOKEN_EXPIRED)
    case AUTH_STATUS.TOKEN_INVALID:
      return new Error(ERROR_CODES.AUTH_TOKEN_INVALID)
    default:
      return new Error(ERROR_CODES.AUTH_TOKEN_NOT_FOUND)
  }
}

const rules = {
  isAuthenticatedUser: rule('isAuthenticatedUser')((_parent, _args, ctx: Context, _info) => checkAuthentication(ctx)),

  isSuperUser: rule('isSuperUser')(async (_parent, _args, ctx: Context, _info) => {
    const authentication = checkAuthentication(ctx)
    if (authentication !== true) return authentication

    const requester = await getRequester(ctx.userId)
    return requester?.isSuper ? true : forbidden()
  }),
}

export default rules
