import { GraphQLClient } from 'graphql-request'
import { PATHNAME } from '@root/src/client/consts'
import { getAuthTokenFromLocalStorage } from './authentication'

export const graphQLClient = new GraphQLClient(PATHNAME.GRAPHQL, {
  headers: {
    authorization: `Bearer ${getAuthTokenFromLocalStorage()}`,
  },
})

/** 서버가 사용자에게 보여주려고 보낸 에러(extraCode 포함)만 그대로 노출하고, 나머지는 기본 문구를 사용한다 */
export function getErrorMessage(error: any, fallback: string): string {
  const graphQLError = error?.response?.errors?.[0]
  return graphQLError?.extensions?.extraCode ? graphQLError.message : fallback
}
