import {
  asNexusMethod,
  makeSchema,
  nonNull,
  nullable,
  objectType,
  extendType,
  list,
  stringArg,
  intArg,
  booleanArg,
  arg,
} from 'nexus'
import { ApolloError } from 'apollo-server-micro'
import { compare, hash } from 'bcryptjs'
import { generateToken } from '@server/apollo/utils'
import prisma from '@server/prisma'

export const AuthenticationMutation = extendType({
  type: 'Mutation',
  definition(t) {
    t.field('signup', {
      type: 'AuthPayload',
      args: {
        name: nonNull(stringArg()),
        password: nonNull(stringArg()),
        clubId: intArg(),
        isAdmin: booleanArg(),
      },
      resolve: async (_, { name, password, clubId, isAdmin }, ctx) => {
        /** 이미 있는 계정은 절대 덮어쓰지 않는다. 비밀번호 재설정은 updateUser(계정 관리)를 사용 */
        const existingUser = await prisma.user.findUnique({
          where: { name },
          select: { id: true },
        })
        if (existingUser) throw new ApolloError('Duplicate name')

        try {
          const user = await prisma.user.create({
            data: {
              name,
              password: await hash(password, 10),
              isAdmin: isAdmin ?? false,
              club: clubId ? { connect: { id: clubId } } : undefined,
            },
          })

          return {
            token: generateToken({ userId: user.id }),
            user,
          }
        } catch (e: any) {
          if (e.code === 'P2002') {
            throw new ApolloError('Duplicate name')
          }
          console.error(e)
          throw new ApolloError('Signup failed')
        }
      },
    })

    t.field('login', {
      type: 'AuthPayload',
      args: {
        name: nonNull(stringArg()),
        password: nonNull(stringArg()),
      },
      resolve: async (_, { name, password }, ctx) => {
        /** search user by name */
        const user = await prisma.user.findUnique({
          where: {
            name,
          },
        })
        if (!user) {
          throw new ApolloError('User not found', null, {
            extraCode: 'USER_NOT_FOUND',
          })
        }

        /** compare password */
        const isPasswordValid = await compare(password, user.password)
        if (!isPasswordValid) {
          throw new ApolloError('Invalid password', null, {
            extraCode: 'INVALID_PASSWORD',
          })
        }

        /** generate token and return */
        const token = generateToken({ userId: user.id })
        return {
          token,
          user,
        }
      },
    })

    t.field('updateUser', {
      type: 'User',
      args: {
        id: nonNull(intArg()),
        name: stringArg(),
        password: stringArg(),
      },
      resolve: async (_, { id, name, password }, ctx) => {
        const requester = await prisma.user.findUnique({
          where: { id: ctx.userId },
        })

        /** 본인이거나 isSuper여야만 비밀번호/이름 변경 허용 */
        if (!requester || (requester.id !== id && !requester.isSuper)) {
          throw new ApolloError('권한이 없습니다', null, {
            extraCode: 'FORBIDDEN',
          })
        }

        let hashedPassword = undefined

        if (password) {
          hashedPassword = await hash(password, 10)
        }

        return prisma.user.update({
          where: {
            id,
          },
          data: {
            name,
            password: hashedPassword,
          },
        })
      },
    })

    t.field('changePassword', {
      type: 'AuthPayload',
      args: {
        id: nonNull(intArg()),
        password: nonNull(stringArg()),
        newPassword: nonNull(stringArg()),
      },
      resolve: async (_, { id, password, newPassword }, ctx) => {
        /** 본인 비밀번호만 변경 가능 */
        if (ctx.userId !== id) {
          throw new ApolloError('권한이 없습니다', null, {
            extraCode: 'FORBIDDEN',
          })
        }

        let user = null
        try {
          user = await prisma.user.findUnique({
            where: {
              id,
            },
          })
        } catch (e) {
          throw Error('invalid_user')
        }

        if (!user) {
          throw Error('invalid_user')
        }
        const passwordValid = await compare(password, user.password)
        if (!passwordValid) {
          throw Error('invalid_password')
        }
        const hashedPassword = await hash(newPassword, 10)
        user = await prisma.user.update({
          where: { id },
          data: {
            password: hashedPassword,
          },
        })
        const token = generateToken({ userId: user.id })
        return {
          token,
          user,
        }
      },
    })
  },
})
