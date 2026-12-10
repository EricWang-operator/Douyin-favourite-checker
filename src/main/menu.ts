import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { GITHUB_REPO_URL, type MenuCommand } from '../shared/contracts'

export function buildAppMenu(params: {
  getMainWindow: () => BrowserWindow | null
  sendCommand: (command: MenuCommand) => void
  onOpenDataDir: () => void
  onExportDiagnostics: () => void
}): void {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: '关于 Douyin Favourite Checker' },
              { type: 'separator' as const },
              {
                label: '偏好设置…',
                accelerator: 'Cmd+,',
                click: () => params.sendCommand('app:openSettings')
              },
              {
                label: '检查更新…',
                click: () => params.sendCommand('app:checkUpdates')
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: '隐藏应用' },
              { role: 'hideOthers' as const, label: '隐藏其他' },
              { role: 'unhide' as const, label: '全部显示' },
              { type: 'separator' as const },
              { role: 'quit' as const, label: '退出' }
            ]
          }
        ]
      : []),
    {
      label: '文件',
      submenu: [
        {
          label: '切换账号…',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => params.sendCommand('account:switch')
        },
        {
          label: '添加并登录新账号',
          click: () => params.sendCommand('account:add')
        },
        { type: 'separator' },
        {
          label: '更新最新点赞',
          accelerator: 'CmdOrCtrl+R',
          click: () => params.sendCommand('sync:head')
        },
        {
          label: '继续同步历史点赞',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => params.sendCommand('sync:history')
        },
        { type: 'separator' },
        {
          label: '更新最新收藏',
          click: () => params.sendCommand('sync:collectionsHead')
        },
        {
          label: '同步全部收藏夹',
          click: () => params.sendCommand('sync:collectionsHistory')
        },
        { type: 'separator' },
        {
          label: '更新最新发布',
          click: () => params.sendCommand('sync:postsHead')
        },
        {
          label: '同步全部发布作品',
          click: () => params.sendCommand('sync:postsHistory')
        },
        { type: 'separator' },
        {
          label: '导出当前列表…',
          accelerator: 'CmdOrCtrl+E',
          click: () => params.sendCommand('export:works')
        },
        { type: 'separator' },
        isMac ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        {
          label: '我的点赞',
          accelerator: 'CmdOrCtrl+1',
          click: () => params.sendCommand('nav:likes')
        },
        {
          label: '我的收藏夹',
          accelerator: 'CmdOrCtrl+2',
          click: () => params.sendCommand('nav:collections')
        },
        {
          label: '我的发布',
          accelerator: 'CmdOrCtrl+3',
          click: () => params.sendCommand('nav:posts')
        },
        {
          label: '数据统计',
          accelerator: 'CmdOrCtrl+4',
          click: () => params.sendCommand('nav:stats')
        },
        { type: 'separator' },
        {
          label: '搜索标题或作者',
          accelerator: 'CmdOrCtrl+F',
          click: () => params.sendCommand('view:focusSearch')
        },
        {
          label: '切换浅色 / 深色外观',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => params.sendCommand('view:toggleTheme')
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '进入全屏幕' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const, label: '切换开发者工具' }])
      ]
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const, label: '前置全部窗口' }]
          : [])
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '在 Finder 中打开数据目录',
          click: () => params.onOpenDataDir()
        },
        {
          label: '导出脱敏诊断日志…',
          click: () => params.onExportDiagnostics()
        },
        { type: 'separator' },
        {
          label: '访问 GitHub 仓库',
          click: () => {
            void shell.openExternal(GITHUB_REPO_URL)
          }
        }
      ]
    }
  ]

  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)
  void params.getMainWindow
}
