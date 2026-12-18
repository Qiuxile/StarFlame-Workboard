import { mountPage } from './bootstrap'
import BoardPage from '@/pages/BoardPage.vue'
import '@/styles/board.scss'

mountPage(BoardPage, { versionBadge: true, ownTitleBar: true })
