/** setup은 DB에 연결하는 코드보다 먼저 실행되어야 한다 */
import './setup'
import { after } from 'node:test'
import { prisma } from './helpers'

import './permissions'
import './login'
import './overlap'
import './time'

after(() => prisma.$disconnect())
