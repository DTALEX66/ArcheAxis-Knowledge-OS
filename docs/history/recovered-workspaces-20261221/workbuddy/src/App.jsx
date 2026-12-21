import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Ban,
  BookOpen,
  Bot,
  BrainCircuit,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Command,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FileSpreadsheet,
  FlaskConical,
  FolderInput,
  GitBranch,
  GraduationCap,
  History,
  Info,
  KeyRound,
  Layers3,
  LayoutDashboard,
  LibraryBig,
  Lightbulb,
  Link2,
  LockKeyhole,
  Menu,
  MessageCircleQuestion,
  Microscope,
  Moon,
  MoreHorizontal,
  Network,
  NotebookPen,
  Orbit,
  PanelRightClose,
  Pause,
  Play,
  PlugZap,
  Plus,
  Quote,
  RefreshCw,
  RotateCcw,
  Route,
  Save,
  ScanText,
  Search,
  Settings2,
  Sheet,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  UploadCloud,
  UserRound,
  X,
} from 'lucide-react'
import './App.css'

const NAV_ITEMS = [
  { id: 'dashboard', label: '工作台', icon: LayoutDashboard, hint: '继续当前现场' },
  { id: 'knowledge', label: '知识库', icon: LibraryBig, hint: '原件与已核知识' },
  { id: 'learning', label: '学习', icon: GraduationCap, hint: '课程、练习与关系' },
  { id: 'research', label: '研究', icon: FlaskConical, hint: '问题与证据' },
  { id: 'ai', label: 'AI 学习', icon: BrainCircuit, hint: '授权、复用与复测' },
  { id: 'settings', label: '设置', icon: Settings2, hint: '扩展与系统边界' },
]

const DOCUMENTS = [
  { id: 'pendulum', type: 'PDF', title: '单摆实验讲义', subtitle: '小角度近似、周期与能量转化', version: 'V2', meta: '12 页 · 8 个来源锚点', status: '已核知识', updated: '今天 19:42', icon: FileText, tone: 'vermilion' },
  { id: 'ods', type: 'ODS', title: '城市热岛观测记录', subtitle: '绿地覆盖率与夜间温差样本', version: 'V1', meta: '4 个工作表 · 2 处疑点', status: '待核疑点', updated: '昨天 16:18', icon: FileSpreadsheet, tone: 'ochre' },
  { id: 'srt', type: 'SRT', title: '海洋与声音 · 讲座字幕', subtitle: '声速、介质与海洋声学定位', version: 'V1', meta: '624 条字幕 · 精确时间锚', status: '已核知识', updated: '12 月 18 日', icon: Captions, tone: 'teal' },
  { id: 'obsidian', type: 'MD', title: 'Obsidian 互通样本', subtitle: '双链、标签与 Vault 回写测试', version: 'V3', meta: '14 个链接 · 1 个冲突', status: '部分证据', updated: '12 月 17 日', icon: Link2, tone: 'blue' },
  { id: 'cell', type: 'EPUB', title: '细胞呼吸图解', subtitle: '从糖酵解到氧化磷酸化', version: 'V1', meta: '3 章 · 6 幅图解', status: '直接可读', updated: '12 月 15 日', icon: BookOpen, tone: 'green' },
]

const TRANSCRIPT = [
  { id: 0, time: '00:01:12,400', label: '01:12.400', text: '今天我们从海洋中的一个基本问题开始：声音如何穿过水体？' },
  { id: 1, time: '00:02:14,880', label: '02:14.880', text: '声音需要介质传播，在水中，分子振动将能量逐步传递下去。' },
  { id: 2, time: '00:05:36,200', label: '05:36.200', text: '温度、盐度与压力共同影响海水中的声速。' },
  { id: 3, time: '00:08:41,120', label: '08:41.120', text: '声音需要介质传播，但不同介质中的传播速度并不相同。' },
]

const CAPABILITY_MAP = [
  { source: 'CAP-0010 · 原件、稳定 ID 与来源谱系', task: '导入资料并保留原件身份', target: '知识库 → 导入来源 / 对象版本', action: '保留', note: '原件、提取正文与已核知识分层呈现' },
  { source: 'CAP-0020 · 多格式解析、OCR 与转换', task: '完成解析并查看损失回执', target: '知识库 → 统一导入任务', action: '合并', note: '原型只模拟步骤，不运行解析器' },
  { source: 'CAP-0110 · 检索、双链、反链与局部图谱', task: '查找并沿关系返回知识', target: '全局搜索 / 学习 → 关系与画布', action: '合并', note: '关系类型与来源分开标识' },
  { source: 'CAP-0030 + CAP-0090 · 来源与研究', task: '组织主张、证据与反证', target: '研究 → 证据核验板', action: '合并', note: '日常校对仍在知识对象内完成' },
  { source: 'CAP-0040 · 诊断、主动提取与复习', task: '学习、作答并延迟复测', target: '学习 → 继续学习 / 练习与复盘', action: '合并', note: '模拟队列不宣称真实 FSRS 调度' },
  { source: 'CAP-0060 · 课程、互动教材与进度', task: '从固定知识生成并学习课程', target: '学习 → 课程 / 当前节互动', action: '保留', note: '旧课程、旧作答与来源版本绑定' },
  { source: 'CAP-0050 · AI 知识包与授权复用', task: '审阅候选、授权、纠正与撤权', target: 'AI 学习 → 候选与授权历史', action: '合并', note: '不读取人类私人笔记和作答' },
  { source: 'CAP-0100 · 五方向互通合同', task: '检查导入、导出、往返与增量', target: '知识库 → 互通与冲突', action: '保留', note: '平台 × 版本 × 方向逐项展示' },
  { source: 'CAP-0070 + CAP-0160 · 仿真与视觉', task: '操作当前知识点的互动表达', target: '课程对象 → 本节互动', action: '预留', note: '本原型仅提供声明式 SVG 教学示意' },
  { source: 'CAP-0080 · 2D/3D/XR 空间记忆', task: '沿路线主动回忆', target: '学习对象 → 空间扩展', action: '预留', note: '先保留 2D/文本降级，未实现 3D/XR' },
  { source: 'CAP-0130 · 插件、Runner 与 MCP', task: '查看扩展资格和执行边界', target: '设置 → 连接与扩展', action: '预留', note: '只读状态，不提供虚假运行按钮' },
  { source: 'CAP-0120 / CAP-0140 / CAP-0150', task: '主题、备份、隐私与模型配置', target: '全局壳 / 设置', action: '保留', note: '真实备份、密钥与请求均不接入' },
]

const INTEROP_ROWS = [
  { platform: 'Obsidian', version: '1.13.7', values: ['部分证据', '部分证据', '部分证据', '部分证据', '部分证据'], note: '唯一有五方向部分证据的样本；插件数据与后台监听仍未确认。' },
  { platform: 'Markdown Folder', version: 'CommonMark 0.31.2', values: ['部分证据', '部分证据', '部分证据', '部分证据', '未执行'], note: '仅选定样例；GFM 与编辑器方言不能由 Markdown 导入推导。' },
  { platform: 'Notion', version: '当前导出样本', values: ['部分证据', '部分证据', '未执行', '未执行', '未执行'], note: 'CSV 不含原生公式、关系和完整视图定义。' },
  { platform: 'Zotero', version: 'API v3 / 文献样本', values: ['部分证据', '部分证据', '部分证据', '未执行', '未执行'], note: '书目交换不等于私人库写入或完整附件迁移。' },
  { platform: 'Anki', version: '26.09.4', values: ['部分证据', '部分证据', '未执行', '未执行', '未执行'], note: '牌组合并与整集合替换语义不同，排期历史另验。' },
]

const initialAiItems = [
  { id: 'pendulum', title: '单摆周期的小角度近似', source: '单摆实验讲义 · 已核知识 V2', scope: '课程问答助手', status: 'candidate', updated: '今天 19:50' },
  { id: 'heat', title: '绿地覆盖率与夜间温差关系', source: '研究项目 · 结论候选 C3', scope: '研究证据整理', status: 'candidate', updated: '昨天 15:26' },
  { id: 'sound', title: '海水声速的影响因素', source: '海洋与声音 · 已核知识 V1', scope: '知识检索助手', status: 'authorized', updated: '12 月 18 日' },
]

function OrbitMark({ small = false }) {
  return (
    <svg className={small ? 'orbit-mark small' : 'orbit-mark'} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="5" fill="currentColor" />
      <ellipse cx="24" cy="24" rx="20" ry="9" stroke="currentColor" strokeWidth="1.6" transform="rotate(-28 24 24)" />
      <ellipse cx="24" cy="24" rx="20" ry="9" stroke="currentColor" strokeWidth="1.6" transform="rotate(42 24 24)" opacity=".55" />
      <circle cx="40" cy="15" r="2.8" fill="var(--accent-warm)" />
    </svg>
  )
}

function Badge({ children, tone = 'neutral', icon: Icon }) {
  return <span className={`badge badge-${tone}`}>{Icon && <Icon size={12} />}{children}</span>
}

function Button({ children, variant = 'secondary', icon: Icon, className = '', ...props }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{Icon && <Icon size={16} />}{children}</button>
}

function Modal({ title, eyebrow, children, onClose, wide = false }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header className="modal-header">
          <div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2 id="modal-title">{title}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="关闭对话框"><X size={20} /></button>
        </header>
        {children}
      </section>
    </div>
  )
}

function App() {
  const [page, setPage] = useState('dashboard')
  const [mobileNav, setMobileNav] = useState(false)
  const [theme, setTheme] = useState(() => localStorage.getItem('aaos.workbuddy.theme') || 'light')
  const [scenario, setScenario] = useState(() => localStorage.getItem('aaos.workbuddy.scenario') || 'returning')
  const [modal, setModal] = useState(null)
  const [toast, setToast] = useState(null)
  const [knowledgeTab, setKnowledgeTab] = useState('all')
  const [learningTab, setLearningTab] = useState('continue')
  const [settingsTab, setSettingsTab] = useState('prototype')
  const [readerDoc, setReaderDoc] = useState('pendulum')
  const [readerLayer, setReaderLayer] = useState('verified')
  const [selectedCue, setSelectedCue] = useState(1)
  const [savedPoint, setSavedPoint] = useState(() => {
    try { return JSON.parse(localStorage.getItem('aaos.workbuddy.reading-point')) || null } catch { return null }
  })
  const [importStep, setImportStep] = useState(0)
  const [importSample, setImportSample] = useState('pendulum')
  const [verifiedImport, setVerifiedImport] = useState(false)
  const [courseVersion, setCourseVersion] = useState('v1')
  const [courseTitle, setCourseTitle] = useState('从单摆看周期与能量')
  const [newCourseTitle, setNewCourseTitle] = useState('我的单摆课程')
  const [newCourseGenerated, setNewCourseGenerated] = useState(false)
  const [answer, setAnswer] = useState(null)
  const [playing, setPlaying] = useState(true)
  const [length, setLength] = useState(1)
  const [explanation, setExplanation] = useState(false)
  const [reviewReveal, setReviewReveal] = useState(false)
  const [reviewDone, setReviewDone] = useState(false)
  const [sourceBroken, setSourceBroken] = useState(false)
  const [aiItems, setAiItems] = useState(initialAiItems)
  const [selectedAi, setSelectedAi] = useState('pendulum')
  const [receipts, setReceipts] = useState([])
  const [searchTerm, setSearchTerm] = useState('')
  const [docFilter, setDocFilter] = useState('')
  const [capabilityFilter, setCapabilityFilter] = useState('')

  const currentDoc = DOCUMENTS.find((doc) => doc.id === readerDoc) || DOCUMENTS[0]
  const currentAi = aiItems.find((item) => item.id === selectedAi) || aiItems[0]
  const period = (2 * Math.PI * Math.sqrt(length / 9.8)).toFixed(2)
  const unavailable = scenario === 'broken' || sourceBroken

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('aaos.workbuddy.theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('aaos.workbuddy.scenario', scenario)
  }, [scenario])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3400)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setModal('search')
      }
      if (event.key === 'Escape') {
        setModal(null)
        setMobileNav(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const navigate = (nextPage) => {
    setPage(nextPage)
    setMobileNav(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const notify = (message, tone = 'success') => setToast({ message, tone })

  const openReader = (id, layer = 'verified') => {
    setReaderDoc(id)
    setReaderLayer(layer)
    if (id === 'srt' && savedPoint?.cueIndex !== undefined) setSelectedCue(savedPoint.cueIndex)
    navigate('reader')
  }

  const openImport = () => {
    setImportStep(0)
    setVerifiedImport(false)
    setModal('import')
  }

  const saveReadingPoint = (returnHome = false) => {
    const point = readerDoc === 'srt'
      ? { doc: 'srt', cueIndex: selectedCue, label: TRANSCRIPT[selectedCue].label, version: 'V1', detail: '海洋与声音 · 讲座字幕' }
      : { doc: readerDoc, label: readerDoc === 'pendulum' ? '第 3 页 · 段落 12' : '当前对象位置', version: currentDoc.version, detail: currentDoc.title }
    setSavedPoint(point)
    localStorage.setItem('aaos.workbuddy.reading-point', JSON.stringify(point))
    notify(`已保存到 ${point.version} · ${point.label}`)
    if (returnHome) navigate('dashboard')
  }

  const updateAiStatus = (status) => {
    setAiItems((items) => items.map((item) => item.id === selectedAi ? { ...item, status } : item))
    notify(status === 'authorized' ? '授权已在模拟状态中生效' : '授权已撤销；历史回执仍保留')
  }

  const simulateReceipt = () => {
    if (currentAi.status !== 'authorized') {
      notify('新调用被拒绝：当前知识项没有有效授权', 'warning')
      return
    }
    const receipt = { id: Date.now(), time: '刚刚', title: currentAi.title, source: currentAi.source }
    setReceipts((items) => [receipt, ...items])
    notify('已生成带来源的模拟使用回执')
  }

  const filteredDocs = useMemo(() => DOCUMENTS.filter((doc) => {
    const matchesFilter = `${doc.title}${doc.subtitle}${doc.type}`.toLowerCase().includes(docFilter.toLowerCase())
    const matchesTab = knowledgeTab === 'all' || (knowledgeTab === 'issues' && doc.status === '待核疑点') || (knowledgeTab === 'verified' && doc.status === '已核知识')
    return matchesFilter && matchesTab
  }), [docFilter, knowledgeTab])

  const searchResults = [
    ...DOCUMENTS.map((doc) => ({ title: doc.title, meta: `${doc.type} · ${doc.version}`, action: () => openReader(doc.id) })),
    { title: '从单摆看周期与能量', meta: '课程 V1 · 第 2 节', action: () => navigate('classroom') },
    { title: '城市热岛效应与绿地覆盖率', meta: '研究问题 · 固定引文', action: () => navigate('research') },
    { title: '单摆周期的小角度近似', meta: 'AI 候选 · 独立权限', action: () => navigate('ai') },
  ].filter((item) => `${item.title}${item.meta}`.toLowerCase().includes(searchTerm.toLowerCase()))

  const renderDashboard = () => {
    if (scenario === 'empty') {
      return (
        <div className="empty-workspace page-enter">
          <div className="empty-orbit"><OrbitMark /><span className="empty-dot dot-one" /><span className="empty-dot dot-two" /></div>
          <span className="eyebrow">首次使用 · 空库演示</span>
          <h1>从第一份可信资料开始</h1>
          <p>导入后可直接阅读，不必先建课。原件、提取正文与已核知识会始终分开保存。</p>
          <Button variant="primary" icon={FolderInput} onClick={openImport}>导入第一份资料</Button>
          <div className="empty-promises">
            <span><ShieldCheck size={16} />原件保持不变</span>
            <span><BookOpen size={16} />无需模型也能阅读</span>
            <span><History size={16} />版本与位置可追溯</span>
          </div>
        </div>
      )
    }

    return (
      <div className="dashboard page-enter">
        <div className="dashboard-heading">
          <div><span className="eyebrow">12 月 20 日 · 周日晚间</span><h1>回到你的知识现场</h1><p>从确定的位置继续，而不是重新寻找上下文。</p></div>
          <Button icon={FolderInput} onClick={openImport}>导入资料</Button>
        </div>

        {scenario === 'broken' && (
          <div className="alert-banner"><AlertTriangle size={19} /><div><strong>上次研究的来源版本不可用</strong><p>保留引文与 ODS 坐标，不会自动打开同名或最新版文件。</p></div><Button onClick={() => navigate('research')}>查看固定引文</Button></div>
        )}

        <section className="dashboard-primary">
          <article className="resume-card">
            <div className="resume-copy">
              <div className="resume-meta"><Badge tone="teal" icon={BookOpen}>继续学习</Badge><span>固定课程 V1</span><span>来源 V1</span></div>
              <h2>从单摆看<br />周期与能量</h2>
              <p>第 2 节 · 能量转化与小角度近似</p>
              <div className="saved-location"><span className="location-pulse" /><div><small>上次明确保存的位置</small><strong>本节互动 · 摆长 1.0 m · 04:18</strong></div></div>
              <Button variant="light" icon={ArrowRight} onClick={() => { setCourseVersion('v1'); setCourseTitle('从单摆看周期与能量'); navigate('classroom') }}>回到本节互动</Button>
            </div>
            <div className="resume-art" aria-hidden="true">
              <svg viewBox="0 0 400 330" fill="none">
                <circle cx="205" cy="166" r="116" stroke="currentColor" opacity=".12" />
                <circle cx="205" cy="166" r="83" stroke="currentColor" opacity=".18" strokeDasharray="3 8" />
                <path d="M87 262C139 213 176 132 198 42" stroke="currentColor" opacity=".28" strokeDasharray="4 7" />
                <path d="M198 42L276 202" stroke="currentColor" strokeWidth="2" />
                <circle cx="198" cy="42" r="8" fill="var(--accent-warm)" />
                <circle cx="276" cy="202" r="24" fill="var(--accent-warm)" />
                <circle cx="276" cy="202" r="36" stroke="var(--accent-warm)" opacity=".32" />
                <path d="M106 254C155 294 252 301 314 240" stroke="currentColor" strokeWidth="2" />
                <path d="M304 235L316 239L312 251" stroke="currentColor" strokeWidth="2" />
                <text x="54" y="70" fill="currentColor" opacity=".55" fontSize="12">ENERGY / PERIOD</text>
                <text x="54" y="92" fill="currentColor" opacity=".85" fontSize="20">T = 2π √ L/g</text>
              </svg>
              <span className="art-note">02 / 05</span>
            </div>
          </article>

          <aside className="review-panel">
            <div className="panel-heading"><div><span className="eyebrow">主动回忆</span><h3>今日复习</h3></div><Badge tone="warm">3 项到期</Badge></div>
            <div className="review-item"><span className="review-index">01</span><div><strong>影响单摆周期的变量</strong><small>物理 · 来自课程 V1</small></div><span className="due-dot" /></div>
            <div className="review-item"><span className="review-index">02</span><div><strong>海水声速的三个变量</strong><small>海洋学 · 字幕 05:36</small></div><span className="due-dot" /></div>
            <div className="review-item"><span className="review-index">03</span><div><strong>糖酵解发生在哪里</strong><small>生物学 · 图解第 1 章</small></div><span className="due-dot" /></div>
            <button className="text-link" onClick={() => { setLearningTab('practice'); navigate('learning') }}>开始主动回忆 <ArrowRight size={15} /></button>
            <p className="simulation-note">演示队列 · 非真实排程结果</p>
          </aside>
        </section>

        <section className="recent-section">
          <div className="section-title"><div><span className="eyebrow">跨对象恢复</span><h2>最近的知识现场</h2></div><span className="section-caption">版本与定位一起保存</span></div>
          <div className="context-list">
            <button className="context-row" onClick={() => openReader('srt')}>
              <span className="context-icon teal"><AudioLines size={20} /></span>
              <span className="context-main"><strong>{savedPoint?.detail || '海洋与声音 · 讲座字幕'}</strong><small>直接阅读 · {savedPoint?.version || 'V1'}</small></span>
              <span className="context-location"><small>保存的字幕锚点</small><strong>{savedPoint?.label || '02:14.880'}</strong></span>
              <ChevronRight size={18} />
            </button>
            <button className="context-row" onClick={() => navigate('research')}>
              <span className="context-icon ochre"><Quote size={20} /></span>
              <span className="context-main"><strong>城市热岛效应与绿地覆盖率</strong><small>研究问题 · 3 条证据 · 1 条反证</small></span>
              <span className="context-location"><small>固定研究引文</small><strong>Sheet1!B7 · V1</strong></span>
              <ChevronRight size={18} />
            </button>
            <button className="context-row" onClick={() => openReader('obsidian')}>
              <span className="context-icon blue"><GitBranch size={20} /></span>
              <span className="context-main"><strong>Obsidian 互通样本</strong><small>Vault 往返 · 发现 1 个增量冲突</small></span>
              <span className="context-location"><small>证据状态</small><strong>部分证据</strong></span>
              <ChevronRight size={18} />
            </button>
          </div>
        </section>

        <section className="dual-chain">
          <div className="chain-intro"><span className="eyebrow">同一知识底座</span><h2>两条学习链，权限不混淆</h2><p>知识事实共享，人的作答与 AI 资产各自版本化。</p></div>
          <div className="chain human-chain"><UserRound size={22} /><div><small>人类学习</small><strong>阅读 → 课程 → 练习 → 迁移</strong></div><ArrowRight size={18} /></div>
          <div className="chain ai-chain"><Bot size={22} /><div><small>AI 学习与复用</small><strong>候选 → 授权 → 回执 → 复测</strong></div><ArrowRight size={18} /></div>
        </section>
      </div>
    )
  }

  const renderInterop = () => (
    <div className="interop-view page-enter">
      <div className="evidence-summary">
        <div><strong>37</strong><span>平台 / 格式档案</span></div><div><strong>185</strong><span>平台 × 五方向</span></div><div><strong>104</strong><span>部分证据</span></div><div><strong>81</strong><span>未执行，不等于失败</span></div>
      </div>
      <div className="alert-banner info"><Info size={19} /><div><strong>兼容状态不能按平台笼统打勾</strong><p>每一格都绑定来源版本、方向、已知损失和观察记录；以下为代表样本。</p></div></div>
      <div className="table-scroll"><table className="interop-table"><thead><tr><th>平台 / 版本</th><th>导入</th><th>导出</th><th>外部→AAOS→外部</th><th>AAOS→外部→AAOS</th><th>增量同步</th></tr></thead><tbody>{INTEROP_ROWS.map((row) => <tr key={row.platform}><td><strong>{row.platform}</strong><small>{row.version}</small><p>{row.note}</p></td>{row.values.map((value, index) => <td key={index}><Badge tone={value === '部分证据' ? 'ochre' : 'neutral'}>{value}</Badge></td>)}</tr>)}</tbody></table></div>
      <div className="conflict-card"><div className="conflict-icon"><GitBranch size={24} /></div><div><span className="eyebrow">Obsidian · 增量冲突样本</span><h3>同一笔记在两个位置被修改</h3><p>保留 Vault 原件与 AAOS 候选，不自动覆盖。可比较差异，再决定采用哪一版。</p></div><Button icon={GitBranch} onClick={() => notify('已打开模拟冲突对照；未读写真实 Vault')}>查看冲突对照</Button></div>
    </div>
  )

  const renderKnowledge = () => (
    <div className="page-enter">
      <div className="page-heading"><div><span className="eyebrow">SOURCE BEFORE SUMMARY</span><h1>知识库</h1><p>原件、提取正文、已核知识各自有身份；无需建课即可直接阅读。</p></div><Button variant="primary" icon={Plus} onClick={openImport}>导入来源</Button></div>
      <div className="tabs" role="tablist">
        {[['all', '全部资料'], ['verified', '已核知识'], ['issues', '疑点与对照'], ['interop', '互通与冲突']].map(([id, label]) => <button key={id} role="tab" aria-selected={knowledgeTab === id} className={knowledgeTab === id ? 'active' : ''} onClick={() => setKnowledgeTab(id)}>{label}{id === 'issues' && <span className="tab-count">2</span>}</button>)}
      </div>
      {knowledgeTab === 'interop' ? renderInterop() : <>
        <div className="library-toolbar"><label className="search-field"><Search size={17} /><input value={docFilter} onChange={(event) => setDocFilter(event.target.value)} placeholder="搜索标题、类型或主题" /></label><div className="toolbar-actions"><Button icon={SlidersHorizontal}>筛选</Button><Button icon={Layers3}>集合</Button></div></div>
        <div className="library-layout">
          <section className="document-list" aria-label="资料列表">
            <div className="document-list-head"><span>{filteredDocs.length} 个演示对象</span><span>来源 / 版本</span></div>
            {filteredDocs.map((doc) => { const Icon = doc.icon; return <button className="document-row" key={doc.id} onClick={() => openReader(doc.id)}><span className={`document-icon ${doc.tone}`}><Icon size={22} /></span><span className="document-copy"><span className="document-title"><strong>{doc.title}</strong><Badge tone={doc.status === '已核知识' ? 'teal' : doc.status === '待核疑点' ? 'warm' : 'neutral'}>{doc.status}</Badge></span><small>{doc.subtitle}</small><span className="document-meta">{doc.meta}<i />{doc.updated}</span></span><span className="document-version"><Badge>{doc.type}</Badge><strong>{doc.version}</strong><ChevronRight size={17} /></span></button> })}
            {filteredDocs.length === 0 && <div className="inline-empty"><Search size={24} /><strong>没有匹配的资料</strong><p>清除搜索或切换标签查看其他对象。</p></div>}
          </section>
          <aside className="library-aside">
            <div className="aside-card source-layers"><span className="eyebrow">对象分层</span><h3>同一份资料，三种身份</h3><div><span className="layer-order">01</span><p><strong>资料原件</strong><small>保持原始文件与来源身份</small></p></div><div><span className="layer-order">02</span><p><strong>提取正文</strong><small>解析结果，可对照与修订</small></p></div><div><span className="layer-order">03</span><p><strong>已核知识</strong><small>固定版本，供学习与研究引用</small></p></div></div>
            <div className="aside-card"><span className="eyebrow">待处理</span><h3>2 处来源疑点</h3><p>ODS 合并单元格与一个字幕重复句需要人工确认。</p><button className="text-link" onClick={() => setKnowledgeTab('issues')}>查看疑点 <ArrowRight size={15} /></button></div>
          </aside>
        </div>
      </>}
    </div>
  )

  const renderDocumentBody = () => {
    if (readerDoc === 'srt') {
      return <div className="transcript-view"><div className="content-notice"><Captions size={17} /><span>固定字幕 V1 · 重复语句按时间锚区分，不按文本合并。</span></div>{TRANSCRIPT.map((cue) => <button key={cue.id} className={`transcript-cue ${selectedCue === cue.id ? 'selected' : ''}`} onClick={() => setSelectedCue(cue.id)}><span className="cue-time">{cue.time}</span><span className="cue-text">{cue.text}</span><span className="cue-state">{selectedCue === cue.id ? <><CheckCircle2 size={16} />已选中</> : <CircleDashed size={16} />}</span></button>)}</div>
    }
    if (readerDoc === 'ods') return <OdsGrid highlight />
    if (readerLayer === 'original') {
      return <div className="original-preview"><div className="paper-sheet"><div className="paper-kicker">PHYSICS / MECHANICS</div><h2>单摆：周期与能量</h2><p>实验讲义 · 固定原件 V2</p><div className="paper-figure"><svg viewBox="0 0 240 150"><path d="M40 125Q120 170 200 125" fill="none" stroke="currentColor" strokeDasharray="4 4"/><path d="M120 20L170 115" stroke="currentColor" strokeWidth="2"/><circle cx="120" cy="20" r="5" fill="currentColor"/><circle cx="170" cy="115" r="14" fill="var(--accent-warm)"/></svg></div><div className="paper-lines">{[92, 96, 88, 94, 70, 96, 90, 52].map((width, i) => <span key={i} style={{ width: `${width}%` }} />)}</div><small>第 3 页 / 共 12 页 · 合成演示原件</small></div></div>
    }
    if (readerDoc === 'obsidian') {
      return <article className="reading-article"><div className="content-notice warning"><AlertTriangle size={17} /><span>检测到 1 个增量冲突。当前显示 AAOS 候选 V3，不覆盖 Vault 原件。</span></div><h1>知识不是孤立页面</h1><p className="lead">双链让上下文可发现，但链接文本本身不是稳定身份。</p><h2>链接与版本</h2><p>在 Obsidian 样本中，<mark>[[单摆周期]]</mark> 指向一个固定知识节点。若目标被重命名，应通过稳定 ID 找回，而不是跳向同名页面。</p><div className="linked-note"><Link2 size={18} /><div><strong>[[能量守恒]]</strong><p>人工关系 · 来源 Vault V2 · 反链 3 条</p></div><Badge tone="blue">双链</Badge></div><h2>未解决的引用</h2><p>[[简谐运动实验]] 尚无绑定目标。保留为未解决引用，不创建伪知识。</p></article>
    }
    if (readerDoc === 'cell') {
      return <article className="reading-article"><span className="eyebrow">BIOLOGY · CHAPTER 01</span><h1>细胞呼吸：从葡萄糖到可用能量</h1><p className="lead">细胞呼吸不是一次反应，而是一组彼此衔接的代谢阶段。</p><h2>糖酵解发生在哪里？</h2><p>糖酵解发生在细胞质基质中。一个葡萄糖分子经过一系列酶促反应，形成两个丙酮酸分子，并产生少量 ATP 与 NADH。</p><div className="knowledge-callout"><Lightbulb size={20} /><p>主动回忆提示：先遮住下文，尝试说出糖酵解的位置、原料与主要产物。</p></div></article>
    }
    return <article className="reading-article"><div className={`content-notice ${readerLayer === 'extracted' ? 'warning' : ''}`}>{readerLayer === 'extracted' ? <ScanText size={17} /> : <FileCheck2 size={17} />}<span>{readerLayer === 'extracted' ? '提取正文 · 尚未完成人工核对，不作为固定知识引用。' : '已核知识 V2 · 固定来源锚点，可供课程与研究引用。'}</span></div><span className="eyebrow">MECHANICS · KNOWLEDGE 02</span><h1>单摆的周期与能量转化</h1><p className="lead">一根轻质细线固定上端，下端连接可视为质点的小球。让小球偏离平衡位置后释放，便构成一个单摆。</p><h2 id="period">小角度近似</h2><p>当摆角足够小时，可以将sin θ近似为θ。此时，单摆的周期近似为：</p><div className="formula-block"><span>T = 2π</span><span className="radical">√<i>L / g</i></span><small>小角度近似 · L 为摆长，g 为重力加速度</small></div><p>在<mark>第 3 页 · 段落 12</mark>中，讲义特别指出：周期与摆球质量无关，但与摆长和当地重力加速度有关。</p><h2>能量如何转化</h2><p>小球在最高点时重力势能较大，经过平衡位置时动能较大。忽略空气阻力与悬点摩擦，系统的机械能守恒。</p><div className="knowledge-callout"><Link2 size={20} /><p><strong>关联知识：能量守恒</strong><br />人工确认关系 · 来自固定知识 V2 · 查看反链可返回本段。</p></div><h2>一个常见误解</h2><p>“摆球越重，周期越长”并不符合小角度单摆模型。质量会改变相同条件下的能量尺度，却不出现在周期公式中。</p></article>
  }

  const renderReader = () => (
    <div className="reader-page page-enter">
      <button className="back-link" onClick={() => navigate('knowledge')}><ArrowLeft size={16} />返回知识库</button>
      <div className="reader-heading"><div><div className="reader-title-meta"><Badge>{currentDoc.type}</Badge><Badge tone={readerLayer === 'verified' ? 'teal' : 'ochre'}>{readerLayer === 'verified' ? '已核知识' : readerLayer === 'extracted' ? '提取正文' : '资料原件'}</Badge><span>{currentDoc.version}</span></div><h1>{currentDoc.title}</h1><p>{currentDoc.subtitle}</p></div><div className="reader-actions"><Button icon={Save} onClick={() => saveReadingPoint(false)}>保存位置</Button><Button variant="primary" icon={Check} onClick={() => saveReadingPoint(true)}>保存并返回</Button></div></div>
      {readerDoc !== 'srt' && readerDoc !== 'ods' && <div className="tabs reader-tabs">{[['original', '资料原件'], ['extracted', '提取正文'], ['verified', '已核知识']].map(([id, label]) => <button key={id} className={readerLayer === id ? 'active' : ''} onClick={() => setReaderLayer(id)}>{label}</button>)}</div>}
      <div className="reader-layout"><main className="reader-canvas">{renderDocumentBody()}</main><aside className="source-inspector"><div className="inspector-heading"><span className="eyebrow">SOURCE INSPECTOR</span><h3>来源与定位</h3></div><dl><div><dt>对象 ID</dt><dd>src_{readerDoc}_0021</dd></div><div><dt>固定版本</dt><dd>{currentDoc.version} · 不可变快照</dd></div><div><dt>当前定位</dt><dd>{readerDoc === 'srt' ? TRANSCRIPT[selectedCue].time : readerDoc === 'ods' ? 'Sheet1!B7' : readerLayer === 'original' ? '第 3 页 · 原件视图' : '第 3 页 · 段落 12'}</dd></div><div><dt>来源摘要</dt><dd>7f3a…e21c</dd></div></dl>{readerDoc === 'srt' && <div className="inspector-highlight"><Captions size={18} /><p>相同文本出现在 02:14.880 与 08:41.120。当前选中 <strong>{TRANSCRIPT[selectedCue].label}</strong>。</p></div>}<div className="inspector-section"><h4>版本历史</h4><button><span className="version-dot current" /><div><strong>{currentDoc.version} · 当前固定版</strong><small>来源与定位可读</small></div></button><button><span className="version-dot" /><div><strong>V1 · 旧版快照</strong><small>旧批注与作答仍指向此版</small></div></button></div><div className="inspector-section"><h4>对象内能力</h4><div className="inspector-links"><button onClick={() => notify('批注面板为界面演示')}><NotebookPen size={15} />批注 3</button><button onClick={() => notify('修订记录为界面演示')}><History size={15} />修订记录</button><button onClick={() => { setLearningTab('graph'); navigate('learning') }}><Network size={15} />双链与反链</button></div></div>{readerLayer === 'extracted' && <Button variant="primary" icon={FileCheck2} onClick={() => { setReaderLayer('verified'); setVerifiedImport(true); notify('已创建模拟已核知识版本；原件不变') }}>确认核对结果</Button>}{verifiedImport && <Badge tone="teal" icon={Check}>已生成独立知识版本</Badge>}</aside></div>
    </div>
  )

  const renderLearning = () => (
    <div className="page-enter">
      <div className="page-heading"><div><span className="eyebrow">LEARN FROM VERIFIED KNOWLEDGE</span><h1>学习</h1><p>直接读知识，或按需生成课程；练习、反馈与回源始终相连。</p></div><Button variant="primary" icon={Sparkles} onClick={() => setModal('generate')}>生成课程</Button></div>
      <div className="tabs">{[['continue', '继续学习'], ['courses', '课程'], ['interactive', '互动课件'], ['practice', '练习与复盘'], ['graph', '关系与画布']].map(([id, label]) => <button key={id} className={learningTab === id ? 'active' : ''} onClick={() => setLearningTab(id)}>{label}</button>)}</div>
      {learningTab === 'continue' && <div className="learning-home"><section className="current-course"><div className="course-visual"><OrbitMark /><span>PHYSICS</span></div><div className="course-copy"><Badge tone="teal">固定课程 V1</Badge><h2>从单摆看周期与能量</h2><p>下一活动：操作摆长，观察周期变化，再回答一个无提示问题。</p><div className="progress-track"><span style={{ width: '42%' }} /></div><small>2 / 5 节 · 定位到具体互动，而非只记百分比</small><Button variant="primary" icon={Play} onClick={() => { setCourseTitle('从单摆看周期与能量'); setCourseVersion('v1'); navigate('classroom') }}>继续第 2 节</Button></div></section><aside className="learning-plan"><span className="eyebrow">今日学习路径</span><h3>一个明确下一步</h3>{['复习 3 个到期知识卡', '完成单摆第 2 节互动', '无提示复述周期公式'].map((item, i) => <div className="plan-step" key={item}><span>{i + 1}</span><p>{item}</p>{i === 0 && <Badge tone="warm">到期</Badge>}</div>)}<p className="simulation-note">路径与计数均为模拟内容</p></aside></div>}
      {learningTab === 'courses' && <div className="course-grid">{newCourseGenerated && <CourseCard title={newCourseTitle} tag="本地规则生成" meta="3 节 · 固定来源 V2" color="teal" onClick={() => { setCourseTitle(newCourseTitle); setCourseVersion('v1'); navigate('classroom') }} />}<CourseCard title="从单摆看周期与能量" tag="物理 · V1 / V2" meta="5 节 · 2 个互动 · 旧作答可读" color="dark" onClick={() => { setCourseTitle('从单摆看周期与能量'); setCourseVersion('v1'); navigate('classroom') }} /><CourseCard title="城市为何更热" tag="地理 · V1" meta="4 节 · 3 个证据锚点" color="ochre" onClick={() => notify('已选中城市地理课程；本原型重点演示单摆课堂')} /><CourseCard title="细胞呼吸图解" tag="生物 · V1" meta="3 章 · 6 幅图解" color="green" onClick={() => openReader('cell')} /></div>}
      {learningTab === 'interactive' && <div className="interactive-layout"><section className="interactive-feature"><div><Badge tone="teal">依附当前课程关键点</Badge><h2>摆长如何改变周期？</h2><p>不是独立的样本游乐场。打开后仍保留课程 V1、章节位置、来源与作答。</p><Button variant="primary" icon={Play} onClick={() => navigate('classroom')}>打开本节互动</Button></div><PendulumGraphic length={1} playing /></section><aside className="future-list"><span className="eyebrow">同一对象上的扩展</span><div><Sheet size={18} /><p><strong>声明式 2D 互动</strong><small>可点演示 · SVG</small></p><Badge tone="teal">原型</Badge></div><div><Layers3 size={18} /><p><strong>单个 GLB 热点</strong><small>需素材与离线验证</small></p><Badge>预留</Badge></div><div><Route size={18} /><p><strong>2D / 文本记忆路线</strong><small>主动回忆优先</small></p><Badge>规划</Badge></div><div><Orbit size={18} /><p><strong>3D / XR 记忆宫殿</strong><small>未实现，不作兼容承诺</small></p><Badge>未来</Badge></div></aside></div>}
      {learningTab === 'practice' && <div className="practice-layout"><section className="recall-card"><div className="recall-top"><Badge tone="warm">主动回忆 · 演示</Badge><span>来源在作答后可见</span></div><span className="eyebrow">PHYSICS / QUESTION 01</span><h2>在小角度单摆模型中，摆球质量增大，周期会如何变化？</h2>{!reviewReveal ? <Button variant="primary" icon={Eye} onClick={() => setReviewReveal(true)}>我已作答，显示答案</Button> : <div className="answer-panel"><strong>周期不变。</strong><p>小角度近似下 T = 2π√(L/g)，质量不在公式中。</p><button className="source-link" onClick={() => openReader('pendulum')}><Link2 size={15} />回到已核知识 V2 · 第 3 页段落 12</button>{!reviewDone ? <div className="self-grade"><span>这次是否独立答对？</span><Button onClick={() => { setReviewDone(true); notify('已记录模拟自评：仍需复习') }}>仍需复习</Button><Button variant="primary" onClick={() => { setReviewDone(true); notify('已记录模拟自评：正确') }}>独立答对</Button></div> : <Badge tone="teal" icon={Check}>模拟自评已记录，不改变真实排程</Badge>}</div>}</section><aside className="review-history"><History size={22} /><h3>历史不被新卡覆盖</h3><p>若知识升级为 V3，旧卡 revision 与作答仍固定到 V2。失效时应提示复核，而不是静默换题。</p><div><GitBranch size={16} />card_rev_03 → knowledge_v2</div></aside></div>}
      {learningTab === 'graph' && <KnowledgeGraph onOpen={() => openReader('pendulum')} />}
    </div>
  )

  const renderClassroom = () => (
    <div className="classroom-page page-enter">
      <button className="back-link" onClick={() => navigate('learning')}><ArrowLeft size={16} />返回学习库</button>
      <div className="classroom-heading"><div><div className="reader-title-meta"><Badge tone="teal">课程 {courseVersion === 'v1' ? 'V1' : 'V2'}</Badge><span>来源 {courseVersion === 'v1' ? 'V1' : 'V2'}</span><span>第 2 / 5 节</span></div><h1>{courseTitle}</h1><p>能量转化与小角度近似</p></div><div className="classroom-actions"><Button icon={History} onClick={() => setModal('versions')}>版本与作答</Button><Button variant="primary" icon={Save} onClick={() => notify(`已保存 ${courseVersion.toUpperCase()} · 第 2 节 · 当前互动位置`)}>保存学习位置</Button></div></div>
      {courseVersion === 'v1' && <div className="version-banner"><GitBranch size={17} /><span>你正在查看固定旧课 V1。新课程 V2 已可用，但不会覆盖这里的讲解与作答。</span><button onClick={() => setModal('versions')}>比较版本</button></div>}
      <div className="lesson-layout"><aside className="lesson-outline"><span className="eyebrow">课程大纲</span>{['观察：什么在摆动', '周期与能量转化', '变量：摆长与重力', '练习：独立解释', '迁移：钟摆与计时'].map((item, index) => <button className={index === 1 ? 'active' : ''} key={item}><span>{index < 1 ? <Check size={14} /> : index + 1}</span><div><strong>{item}</strong><small>{index === 1 ? '当前 · 互动与练习' : index < 1 ? '已完成' : '未开始'}</small></div></button>)}<div className="outline-source"><FileText size={16} /><p>来源：单摆实验讲义<br /><strong>{courseVersion === 'v1' ? 'V1 · 第 4 页' : 'V2 · 第 7 页'}</strong></p></div></aside><main className="lesson-main"><article className="lesson-copy"><span className="eyebrow">SECTION 02 / KEY IDEA</span><h2>摆动的节奏，藏在哪里？</h2><p className="lead">先观察，再操作。不要急着背公式：当摆长改变时，注意完成一次往返所需的时间。</p>{courseVersion === 'v2' && <div className="content-notice"><Sparkles size={16} /><span>V2 增补：先用 30° 以上的大摆角作反例，再讨论小角度近似的适用范围。</span></div>}<h3>从能量看一次往返</h3><p>最高点：速度较小，重力势能较大。平衡位置：速度较大，动能较大。忽略耗散时，两种能量持续转换，而总机械能保持不变。</p><button className="explain-button" onClick={() => setExplanation(!explanation)}><MessageCircleQuestion size={18} />讲解这个公式<small>预置讲解 · 未调用模型</small><ChevronDown size={16} /></button>{explanation && <div className="explanation"><Lightbulb size={19} /><p>T 表示周期，L 表示摆长，g 表示重力加速度。摆长越长，周期越长；g 越大，周期越短。这里使用小角度近似。</p></div>}</article><section className="pendulum-lab"><div className="lab-heading"><div><Badge tone="teal">本节互动</Badge><h3>改变摆长，观察周期</h3></div><Badge>教学示意</Badge></div><PendulumGraphic length={length} playing={playing} period={period} /><div className="lab-controls"><label><span>摆长 L <strong>{length.toFixed(1)} m</strong></span><input type="range" min="0.4" max="1.6" step="0.1" value={length} onChange={(event) => setLength(Number(event.target.value))} /></label><div className="period-readout"><small>小角度近似周期</small><strong>{period} s</strong></div><div className="lab-buttons"><button className="icon-button" onClick={() => setPlaying(!playing)} aria-label={playing ? '暂停摆动' : '开始摆动'}>{playing ? <Pause size={18} /> : <Play size={18} />}</button><button className="icon-button" onClick={() => { setLength(1); setPlaying(true) }} aria-label="重置互动"><RotateCcw size={18} /></button></div></div><p className="simulation-note">SVG 教学示意；周期公式使用小角度近似，非专业物理仿真。</p><div className="lab-question"><span className="eyebrow">观察后回答</span><h4>摆长增加时，小角度单摆的周期如何变化？</h4><div className="answer-options">{['变长', '变短', '保持不变'].map((option) => <button key={option} className={answer === option ? option === '变长' ? 'correct' : 'wrong' : ''} onClick={() => setAnswer(option)} disabled={courseVersion === 'v2'}>{answer === option && (option === '变长' ? <Check size={15} /> : <X size={15} />)}{option}</button>)}</div>{courseVersion === 'v2' ? <p className="answer-feedback">V2 是独立课程版本。切回 V1 可查看原作答。</p> : answer ? <p className={`answer-feedback ${answer === '变长' ? 'success' : 'error'}`}>{answer === '变长' ? '正确。T 与 √L 成正比；这次模拟作答固定到课程 V1。' : '再观察一次公式中的 L。你的旧作答会保留，可重新选择。'}</p> : <p className="answer-feedback">作答固定到当前课程版本，不会被 V2 改写。</p>}</div></section></main></div>
    </div>
  )

  const renderResearch = () => (
    <div className="page-enter">
      <div className="page-heading"><div><span className="eyebrow">QUESTION / EVIDENCE / REVISION</span><h1>研究</h1><p>研究问题连接独立来源与固定引文；日常资料校对仍留在知识对象内。</p></div><Button variant="primary" icon={Plus} onClick={() => notify('新建研究问题为界面预留，未写入真实数据库')}>新建研究问题</Button></div>
      <div className="research-layout"><aside className="research-list"><span className="eyebrow">研究项目</span><button className="active"><span className="project-code">R-017</span><strong>城市热岛效应与绿地覆盖率</strong><small>3 条证据 · 1 条反证 · V4</small></button><button><span className="project-code">R-012</span><strong>海水声速的季节变化</strong><small>2 个独立来源 · 未决</small></button><button><span className="project-code">R-006</span><strong>间隔复习与迁移表现</strong><small>方法草稿 · 非效果证明</small></button><div className="research-boundary"><Microscope size={20} /><p>自动综述、专业数据库与科研 Agent<br /><strong>规划，未接入</strong></p></div></aside><main className="research-board"><div className="research-title"><div><Badge tone="ochre">研究问题 R-017</Badge><h2>绿地覆盖率提高，是否与夜间热岛强度降低相关？</h2><p>范围：合成城市样本 · 仅演示证据组织，不构成真实科学结论。</p></div><Button icon={History}>修订 V4</Button></div><div className="evidence-columns"><section><div className="evidence-heading"><span className="evidence-marker support" /><h3>支持证据</h3><Badge tone="teal">2</Badge></div><article className="evidence-card"><div><Badge>观测记录</Badge><span>独立来源 A</span></div><p>12 个合成街区中，绿地覆盖率与夜间温差呈负相关趋势。</p><button onClick={() => unavailable ? notify('无法回源：固定 ODS V1 当前不可用', 'warning') : setModal('ods')}><Quote size={15} />ODS V1 · Sheet1!B7 <ArrowRight size={14} /></button></article><article className="evidence-card"><div><Badge>遥感笔记</Badge><span>独立来源 B</span></div><p>同一合成样本的植被指数与地表温度空间分布可作辅助对照。</p><button onClick={() => notify('打开固定 PDF V2 · 第 6 页为界面演示')}><Quote size={15} />PDF V2 · 第 6 页 <ArrowRight size={14} /></button></article></section><section><div className="evidence-heading"><span className="evidence-marker counter" /><h3>反证与限制</h3><Badge tone="warm">1</Badge></div><article className="evidence-card counter-card"><div><Badge tone="warm">反证</Badge><span>独立来源 C</span></div><p>建筑密度可能同时影响绿地比例与夜间散热，相关关系不能直接写成因果。</p><button onClick={() => notify('反证来源为合成研究材料')}><Quote size={15} />研究笔记 V1 · 段落 8 <ArrowRight size={14} /></button></article><div className="uncertainty"><AlertTriangle size={18} /><p><strong>尚未排除混杂变量</strong><br />需要固定建筑密度、材料与时间窗口后再比较。</p></div></section></div><section className="conclusion-card"><span className="eyebrow">当前结论 · 人工判断</span><p>在限定样本中可记录“相关趋势”，但不能据此宣称绿地增加必然导致热岛强度下降。</p><div><span>结论版本 C4</span><span>证据固定到各自来源版本</span><Badge tone="ochre">待复核</Badge></div></section></main><aside className="citation-rail"><span className="eyebrow">固定引文</span><div className={`pinned-citation ${unavailable ? 'broken' : ''}`}><FileSpreadsheet size={22} /><h3>城市热岛观测记录</h3><p>ODS V1 · Sheet1!B7</p><code>source_sha256: 19bf…08ad</code>{unavailable ? <div className="citation-error"><AlertTriangle size={16} /><span>来源版本不可用。保留引文与坐标，不打开同名最新版。</span></div> : <div className="citation-ok"><CheckCircle2 size={16} /><span>来源身份与坐标可定位</span></div>}<Button variant={unavailable ? 'secondary' : 'primary'} icon={ExternalLink} onClick={() => unavailable ? notify('回源失败：未找到固定 ODS V1；没有替代打开其他版本', 'warning') : setModal('ods')}>回到原单元格</Button></div><Button icon={AlertTriangle} onClick={() => { setSourceBroken(!sourceBroken); if (scenario === 'broken') setScenario('returning') }}>{unavailable ? '恢复演示来源' : '模拟来源失效'}</Button><div className="revision-mini"><h4>最近修订</h4><div><span>V4</span><p>加入建筑密度反证<small>今天 18:20</small></p></div><div><span>V3</span><p>固定 ODS B7 引文<small>昨天 15:02</small></p></div></div></aside></div>
    </div>
  )

  const renderAi = () => (
    <div className="page-enter">
      <div className="page-heading"><div><span className="eyebrow">SEPARATE LEARNING, EXPLICIT PERMISSION</span><h1>AI 学习</h1><p>AI 从候选到授权、使用与复测；人的作答和私人笔记不会自动进入这里。</p></div><Badge tone="teal" icon={ShieldCheck}>独立权限与版本</Badge></div>
      <div className="ai-boundary"><LockKeyhole size={20} /><div><strong>知识可共享，学习记录不共享</strong><p>这里只使用明确授权的固定知识；不读取人类课程作答、复习历史或私人批注。</p></div></div>
      <div className="ai-pipeline">{[['01', '候选审阅', '来源与用途'], ['02', '明确授权', '对象与版本'], ['03', '使用回执', '调用可追溯'], ['04', '纠正复测', '不覆盖历史']].map(([n, title, sub], i) => <div key={n} className={i === 1 && currentAi.status === 'authorized' ? 'active' : ''}><span>{n}</span><p><strong>{title}</strong><small>{sub}</small></p>{i < 3 && <ArrowRight size={16} />}</div>)}</div>
      <div className="ai-layout"><section className="ai-list"><div className="ai-list-heading"><h3>知识候选与资产</h3><Button icon={Plus} onClick={() => setModal('correction')}>提交纠正候选</Button></div>{aiItems.map((item) => <button key={item.id} className={`ai-item ${selectedAi === item.id ? 'active' : ''}`} onClick={() => setSelectedAi(item.id)}><span className="ai-item-icon"><BrainCircuit size={19} /></span><div><strong>{item.title}</strong><small>{item.source}</small><span>{item.updated}</span></div><AiStatus status={item.status} /></button>)}</section><section className="ai-detail"><div className="ai-detail-heading"><div><AiStatus status={currentAi.status} /><h2>{currentAi.title}</h2><p>{currentAi.source}</p></div><button className="icon-button"><MoreHorizontal size={20} /></button></div><dl className="permission-grid"><div><dt><KeyRound size={15} />授权用途</dt><dd>{currentAi.scope}</dd></div><div><dt><Database size={15} />可见范围</dt><dd>仅此固定知识项</dd></div><div><dt><UserRound size={15} />授权主体</dt><dd>本地用户 · 模拟</dd></div><div><dt><History size={15} />历史策略</dt><dd>撤权后保留旧回执</dd></div></dl><div className="ai-actions">{currentAi.status === 'candidate' && <Button variant="primary" icon={ShieldCheck} onClick={() => updateAiStatus('authorized')}>授权演示</Button>}{currentAi.status === 'authorized' && <><Button variant="primary" icon={Play} onClick={simulateReceipt}>模拟一次使用</Button><Button icon={Ban} onClick={() => updateAiStatus('revoked')}>撤销授权</Button></>}{currentAi.status === 'revoked' && <><Button icon={Play} onClick={simulateReceipt}>尝试新调用</Button><Button variant="primary" icon={RefreshCw} onClick={() => updateAiStatus('authorized')}>重新授权</Button></>}{currentAi.status === 'candidate' && <Button icon={Play} onClick={simulateReceipt}>尝试未授权调用</Button>}</div><div className="receipt-section"><div className="section-title"><h3>使用与回执</h3><span>{receipts.length} 条本次模拟</span></div>{receipts.length === 0 ? <div className="receipt-empty"><CircleDashed size={20} /><p>尚无本次模拟调用。授权后可生成带来源的回执。</p></div> : receipts.map((receipt) => <div className="receipt-row" key={receipt.id}><CheckCircle2 size={18} /><div><strong>{receipt.title}</strong><small>{receipt.time} · {receipt.source}</small></div><Badge tone="teal">有源回执</Badge></div>)}</div><div className="evaluation-card"><FlaskConical size={20} /><div><strong>纠正、评测与复测</strong><p>纠正只生成新候选，不静默覆盖已核知识；复测结果与原回答分别保留。</p></div><Button onClick={() => setModal('correction')}>创建纠正候选</Button></div></section></div>
    </div>
  )

  const renderSettings = () => (
    <div className="page-enter">
      <div className="page-heading"><div><span className="eyebrow">LOCAL, LEGIBLE, REVERSIBLE</span><h1>设置与能力蓝图</h1><p>真实配置与规划状态分开显示；本原型不收集密钥、不发送请求。</p></div><Badge tone="teal" icon={ShieldCheck}>纯前端隔离目录</Badge></div>
      <div className="tabs settings-tabs">{[['prototype', '原型演示'], ['appearance', '外观'], ['models', '模型与匹配'], ['extensions', '连接与扩展'], ['privacy', '数据与隐私'], ['blueprint', '能力去向表']].map(([id, label]) => <button key={id} className={settingsTab === id ? 'active' : ''} onClick={() => setSettingsTab(id)}>{label}</button>)}</div>
      {settingsTab === 'prototype' && <div className="settings-grid"><section className="settings-card scenario-card"><span className="eyebrow">PROTOTYPE SCENES</span><h2>用同一套数据走出不同状态</h2><p>只改变独立键名下的前端模拟状态，不接触真实资料。</p><div className="scenario-options">{[{ id: 'returning', title: '回访与续读', desc: '显示已保存课程、字幕和固定研究引文', icon: History }, { id: 'empty', title: '首次空库', desc: '只保留导入资料的明确下一步', icon: FolderInput }, { id: 'broken', title: '来源恢复失败', desc: '保留引文与坐标，不替代打开其他版本', icon: AlertTriangle }].map((item) => { const Icon = item.icon; return <button key={item.id} className={scenario === item.id ? 'active' : ''} onClick={() => { setScenario(item.id); if (item.id !== 'broken') setSourceBroken(false) }}><Icon size={21} /><div><strong>{item.title}</strong><small>{item.desc}</small></div><span className="radio-mark">{scenario === item.id && <Check size={13} />}</span></button> })}</div><Button variant="primary" icon={ArrowRight} onClick={() => navigate('dashboard')}>按当前场景打开工作台</Button></section><aside className="settings-card"><span className="eyebrow">LOCAL STORAGE</span><h3>独立模拟存储</h3><div className="storage-key"><code>aaos.workbuddy.theme</code><span>外观</span></div><div className="storage-key"><code>aaos.workbuddy.scenario</code><span>场景</span></div><div className="storage-key"><code>aaos.workbuddy.reading-point</code><span>读点</span></div><p>刷新后保留主题、场景与明确保存的字幕读点；其他交互为本次会话状态。</p><Button icon={RotateCcw} onClick={() => { localStorage.removeItem('aaos.workbuddy.reading-point'); setSavedPoint(null); notify('已清除独立模拟读点') }}>清除模拟读点</Button></aside></div>}
      {settingsTab === 'appearance' && <div className="settings-grid"><section className="settings-card"><span className="eyebrow">APPEARANCE</span><h2>知识编辑台外观</h2><p>暖白纸张与深墨绿导航为默认；暗色保留相同层级与状态色。</p><div className="theme-options"><button className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')}><Sun size={22} /><strong>暖白</strong><small>适合阅读与校对</small></button><button className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')}><Moon size={22} /><strong>墨夜</strong><small>低照度学习环境</small></button></div></section><aside className="settings-card"><h3>可访问性</h3><div className="setting-line"><span>键盘焦点</span><Badge tone="teal">已呈现</Badge></div><div className="setting-line"><span>减少动态效果</span><Badge tone="teal">跟随系统</Badge></div><div className="setting-line"><span>窄屏布局</span><Badge tone="teal">已适配</Badge></div></aside></div>}
      {settingsTab === 'models' && <div className="settings-grid"><section className="settings-card"><span className="eyebrow">MODEL & MATCHING</span><h2>模型不是阅读的前置条件</h2><p>静态资料与固定课程始终可读。以下仅展示连接状态，没有密钥输入与真实请求。</p>{['本地模型 · Ollama', '课程生成 Provider', '语义匹配 Provider'].map((name) => <div className="provider-row" key={name}><PlugZap size={19} /><div><strong>{name}</strong><small>未配置 · 未验证 · 未连接</small></div><Badge>未连接</Badge></div>)}</section><aside className="settings-card"><LockKeyhole size={24} /><h3>凭据边界</h3><p>原型不提供 API Key 输入，不读取系统凭据，也不模拟“连接成功”。</p></aside></div>}
      {settingsTab === 'extensions' && <div className="extension-grid">{[{ title: 'H5P 受限内容类型', status: '规划', text: '只评估明确版本与静态退化，不自动执行外来脚本。', icon: Layers3 }, { title: 'MCP / Plugin / Tool', status: '只读', text: '身份、版本、权限与回执分别核验，不提供模拟运行。', icon: PlugZap }, { title: '3D / XR 适配器', status: '未来', text: '普通桌面和 2D 降级优先，不默认沉浸。', icon: Orbit }, { title: '专业求解器与仿真', status: '未接入', text: '外部隔离评估，当前 SVG 互动不冒充专业仿真。', icon: FlaskConical }].map((item) => { const Icon = item.icon; return <section className="settings-card" key={item.title}><Icon size={24} /><Badge>{item.status}</Badge><h3>{item.title}</h3><p>{item.text}</p><Button disabled>真实接入未启用</Button></section> })}</div>}
      {settingsTab === 'privacy' && <div className="settings-grid"><section className="settings-card"><span className="eyebrow">DATA & PRIVACY</span><h2>本地优先，外发需明确授权</h2>{['全局联网与外发策略', '对象级用途与版本授权', '数据目的地与出境提示', '日志与私人学习记录隔离'].map((text) => <div className="setting-line" key={text}><span>{text}</span><Badge>仅界面状态</Badge></div>)}</section><aside className="settings-card"><ArchiveRestore size={24} /><h3>备份与恢复</h3><p>真实备份、恢复和跨设备同步不在原型中执行。</p><Button icon={Download} disabled>导出真实备份（未接入）</Button></aside></div>}
      {settingsTab === 'blueprint' && <div className="blueprint-view"><div className="evidence-summary"><div><strong>186</strong><span>原能力 · 16 个能力族</span></div><div><strong>53</strong><span>core_native 原状态</span></div><div><strong>64</strong><span>worker_backed 原状态</span></div><div><strong>69</strong><span>not_implemented 原状态</span></div></div><div className="alert-banner info"><Info size={19} /><div><strong>原状态不等于本轮验收</strong><p>186 项原证据字段均为 false；72 条特色证据均为 PARTIAL。这里只说明信息架构去向。</p></div></div><label className="search-field blueprint-search"><Search size={17} /><input value={capabilityFilter} onChange={(event) => setCapabilityFilter(event.target.value)} placeholder="搜索原能力、用户任务或新位置" /></label><div className="table-scroll"><table className="capability-table"><thead><tr><th>原能力 / 用户任务</th><th>新位置</th><th>处置</th><th>取舍与边界</th></tr></thead><tbody>{CAPABILITY_MAP.filter((row) => `${row.source}${row.task}${row.target}${row.action}`.toLowerCase().includes(capabilityFilter.toLowerCase())).map((row) => <tr key={row.source}><td><strong>{row.source}</strong><small>{row.task}</small></td><td>{row.target}</td><td><Badge tone={row.action === '保留' ? 'teal' : row.action === '合并' ? 'blue' : 'neutral'}>{row.action}</Badge></td><td>{row.note}</td></tr>)}</tbody></table></div><p className="table-footnote">代表性去重表，不是 186 项逐项实现清单。全部旧能力仍应从原索引追溯；未覆盖项留在原能力目录，不因入口合并而删除。</p></div>}
    </div>
  )

  const renderModal = () => {
    if (modal === 'import') return <Modal title={importStep === 0 ? '选择导入来源' : importStep === 1 ? '确认解析与保管方式' : '导入演示已完成'} eyebrow="纯前端导入演示 · 不读取真实文件" onClose={() => setModal(null)}><div className="stepper">{['选择来源', '确认方式', '打开正文'].map((step, index) => <div className={importStep >= index ? 'active' : ''} key={step}><span>{importStep > index ? <Check size={13} /> : index + 1}</span><small>{step}</small></div>)}</div>{importStep === 0 && <><div className="upload-zone"><UploadCloud size={32} /><strong>拖放区域仅作视觉演示</strong><p>请选择下方合成样例，不会打开系统文件选择器。</p></div><div className="sample-options">{[{ id: 'pendulum', title: '单摆实验讲义.pdf', meta: '合成 PDF · 12 页', icon: FileText }, { id: 'ods', title: '城市热岛观测.ods', meta: '合成表格 · 4 个工作表', icon: Sheet }, { id: 'srt', title: '海洋与声音.srt', meta: '合成字幕 · 624 条', icon: Captions }].map((sample) => { const Icon = sample.icon; return <button key={sample.id} className={importSample === sample.id ? 'active' : ''} onClick={() => setImportSample(sample.id)}><Icon size={20} /><div><strong>{sample.title}</strong><small>{sample.meta}</small></div><span className="radio-mark">{importSample === sample.id && <Check size={13} />}</span></button> })}</div><div className="modal-actions"><Button onClick={() => setModal(null)}>取消</Button><Button variant="primary" icon={ArrowRight} onClick={() => setImportStep(1)}>继续确认</Button></div></>}{importStep === 1 && <><div className="import-review"><div><ShieldCheck size={19} /><p><strong>原件保管</strong><small>保留来源身份，不在原型中改写原文件</small></p><Badge tone="teal">保留</Badge></div><div><ScanText size={19} /><p><strong>模拟解析</strong><small>生成提取正文演示，不运行 OCR 或 Worker</small></p><Badge>模拟</Badge></div><div><FileCheck2 size={19} /><p><strong>人工核对</strong><small>提取正文不会自动冒名已核知识</small></p><Badge tone="ochre">待确认</Badge></div></div><div className="modal-actions"><Button onClick={() => setImportStep(0)}>上一步</Button><Button variant="primary" icon={ScanText} onClick={() => setImportStep(2)}>开始导入演示</Button></div></>}{importStep === 2 && <><div className="import-complete"><CheckCircle2 size={44} /><h3>原件与提取正文已分层</h3><p>这是本地状态演示，没有真实解析、文件写入或数据库记录。</p><div><span>来源身份</span><strong>src_{importSample}_0021</strong><span>解析回执</span><strong>模拟成功 · 0 个真实任务</strong></div></div><div className="modal-actions"><Button onClick={() => setModal(null)}>关闭</Button><Button variant="primary" icon={BookOpen} onClick={() => { setModal(null); openReader(importSample, importSample === 'srt' ? 'verified' : 'extracted') }}>打开提取正文</Button></div></>}</Modal>
    if (modal === 'generate') return <Modal title="从固定资料生成课程" eyebrow="本地规则起草 · 不调用模型" onClose={() => setModal(null)}><div className="generation-source"><FileText size={22} /><div><strong>单摆实验讲义 · 已核知识 V2</strong><small>材料由用户主动选择，来源固定</small></div><Badge tone="teal">已核知识</Badge></div><label className="field-label">课程名称<input className="text-input" value={newCourseTitle} onChange={(event) => setNewCourseTitle(event.target.value)} /></label><div className="outline-draft"><div className="outline-draft-heading"><span className="eyebrow">可编辑大纲草稿</span><Badge>3 节</Badge></div>{['观察摆动与提出变量', '周期、摆长与能量转化', '无提示练习与迁移'].map((item, index) => <div key={item}><span>{index + 1}</span><p>{item}</p><CheckCircle2 size={17} /></div>)}</div><div className="content-notice warning"><Info size={17} /><span>创建的是可点击的演示课程，不代表真实模型生成或后端保存。</span></div><div className="modal-actions"><Button onClick={() => setModal(null)}>取消</Button><Button variant="primary" icon={Sparkles} onClick={() => { setNewCourseGenerated(true); setCourseTitle(newCourseTitle); setCourseVersion('v1'); setAnswer(null); setModal(null); navigate('classroom'); notify('已创建模拟课程并打开本节互动') }}>创建并打开本节互动</Button></div></Modal>
    if (modal === 'versions') return <Modal title="课程版本与作答" eyebrow="旧课不被新版本覆盖" onClose={() => setModal(null)} wide><div className="version-compare"><button className={courseVersion === 'v1' ? 'active' : ''} onClick={() => { setCourseVersion('v1'); setModal(null) }}><div><Badge tone="teal">我的学习版本</Badge><h3>课程 V1</h3><p>来源：单摆实验讲义 V1 · 第 4 页</p></div><dl><div><dt>上次位置</dt><dd>第 2 节 · 04:18</dd></div><div><dt>原作答</dt><dd>{answer ? `“${answer}” · 固定保留` : '尚未作答 · 可在这里完成'}</dd></div><div><dt>互动参数</dt><dd>L = {length.toFixed(1)} m</dd></div></dl></button><button className={courseVersion === 'v2' ? 'active' : ''} onClick={() => { setCourseVersion('v2'); setModal(null) }}><div><Badge tone="warm">新版本可用</Badge><h3>课程 V2</h3><p>来源：单摆实验讲义 V2 · 第 7 页</p></div><dl><div><dt>新增内容</dt><dd>大摆角反例</dd></div><div><dt>V1 作答</dt><dd>不迁移、不覆盖</dd></div><div><dt>打开方式</dt><dd>人工明确切换</dd></div></dl></button></div><div className="modal-actions"><Button onClick={() => setModal(null)}>关闭</Button></div></Modal>
    if (modal === 'ods') return <Modal title="城市热岛观测记录 · ODS V1" eyebrow="固定研究引文回源" onClose={() => setModal(null)} wide><div className="source-modal-meta"><Badge tone="teal" icon={CheckCircle2}>来源身份匹配</Badge><span>Sheet1!B7</span><code>19bf…08ad</code></div><OdsGrid highlight /><div className="content-notice"><Info size={16} /><span>合成 ODS 单元格视图，仅演示“研究引文 → 原工作表与坐标”。</span></div><div className="modal-actions"><Button icon={Copy} onClick={() => notify('已复制固定定位：ODS V1 · Sheet1!B7')}>复制固定定位</Button><Button variant="primary" onClick={() => setModal(null)}>返回研究</Button></div></Modal>
    if (modal === 'correction') return <Modal title="创建纠正候选" eyebrow="不覆盖已核知识" onClose={() => setModal(null)}><div className="correction-original"><span className="eyebrow">当前知识项</span><strong>{currentAi.title}</strong><p>{currentAi.source}</p></div><label className="field-label">纠正说明<textarea className="text-input" rows="4" defaultValue="补充小角度近似的适用范围，并在大摆角条件下提示误差。" /></label><div className="content-notice"><GitBranch size={16} /><span>提交后只形成候选 revision，需要独立审阅、授权与复测。</span></div><div className="modal-actions"><Button onClick={() => setModal(null)}>取消</Button><Button variant="primary" icon={GitBranch} onClick={() => { setModal(null); notify('已创建模拟纠正候选；原知识与授权未改变') }}>保存为候选</Button></div></Modal>
    if (modal === 'search') return <Modal title="搜索整个知识工作区" eyebrow="对象、版本与任务统一检索" onClose={() => setModal(null)}><label className="command-search"><Search size={20} /><input autoFocus value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="搜索知识、课程、研究或 AI 资产" /><kbd>ESC</kbd></label><div className="search-results">{searchResults.map((item) => <button key={`${item.meta}${item.title}`} onClick={() => { setModal(null); item.action() }}><Search size={16} /><div><strong>{item.title}</strong><small>{item.meta}</small></div><ArrowRight size={16} /></button>)}{searchResults.length === 0 && <div className="inline-empty"><Search size={22} /><p>没有匹配对象</p></div>}</div></Modal>
    return null
  }

  const activeNav = page === 'reader' ? 'knowledge' : page === 'classroom' ? 'learning' : page
  const pageTitle = page === 'reader' ? currentDoc.title : page === 'classroom' ? courseTitle : NAV_ITEMS.find((item) => item.id === activeNav)?.label

  return (
    <div className="app-shell">
      {mobileNav && <button className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="关闭导航" />}
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <button className="brand" onClick={() => navigate('dashboard')}><OrbitMark /><span><strong>AAOS</strong><small>星环知识系统</small></span></button>
        <div className="workspace-label"><span className="workspace-dot" /><div><strong>我的本地知识空间</strong><small>离线演示工作区</small></div><ChevronDown size={15} /></div>
        <nav className="main-nav" aria-label="主导航">{NAV_ITEMS.map((item) => { const Icon = item.icon; return <button key={item.id} className={activeNav === item.id ? 'active' : ''} onClick={() => navigate(item.id)} title={item.hint}><Icon size={19} /><span>{item.label}</span>{item.id === 'ai' && <span className="nav-status-dot" />}</button> })}</nav>
        <div className="sidebar-bottom"><div className="prototype-scenario"><label htmlFor="scenario-select"><CircleDashed size={14} />演示场景</label><select id="scenario-select" value={scenario} onChange={(event) => { setScenario(event.target.value); if (event.target.value !== 'broken') setSourceBroken(false) }}><option value="returning">回访与续读</option><option value="empty">首次空库</option><option value="broken">来源恢复失败</option></select></div><div className="prototype-disclaimer"><span>PROTOTYPE 01</span><p>所有内容均为合成演示<br />未连接真实业务服务</p></div></div>
      </aside>
      <div className="workspace-shell">
        <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="打开导航"><Menu size={20} /></button><span className="breadcrumb">星环知识系统</span><ChevronRight size={14} /><strong>{pageTitle}</strong></div><div className="topbar-actions"><button className="global-search" onClick={() => setModal('search')}><Search size={16} /><span>搜索知识、课程与研究</span><kbd><Command size={12} />K</kbd></button><button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? '切换到暗色主题' : '切换到浅色主题'}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button><Button variant="primary" icon={Plus} onClick={openImport} className="top-import">导入</Button></div></header>
        <main className="workspace-content">
          {page === 'dashboard' && renderDashboard()}
          {page === 'knowledge' && renderKnowledge()}
          {page === 'reader' && renderReader()}
          {page === 'learning' && renderLearning()}
          {page === 'classroom' && renderClassroom()}
          {page === 'research' && renderResearch()}
          {page === 'ai' && renderAi()}
          {page === 'settings' && renderSettings()}
        </main>
      </div>
      {renderModal()}
      {toast && <div className={`toast ${toast.tone}`} role="status">{toast.tone === 'warning' ? <AlertTriangle size={19} /> : <CheckCircle2 size={19} />}<span>{toast.message}</span><button onClick={() => setToast(null)} aria-label="关闭提示"><X size={16} /></button></div>}
    </div>
  )
}

function CourseCard({ title, tag, meta, color, onClick }) {
  return <button className={`course-card ${color}`} onClick={onClick}><div className="course-card-art"><OrbitMark /><span>{tag}</span></div><div><Badge>{tag}</Badge><h3>{title}</h3><p>{meta}</p><span className="course-open">打开课程 <ArrowRight size={16} /></span></div></button>
}

function PendulumGraphic({ length, playing, period }) {
  const y = 68 + length * 63
  return <div className="pendulum-graphic"><svg viewBox="0 0 320 230" fill="none" role="img" aria-label={`单摆教学示意，摆长 ${length.toFixed(1)} 米`}><path d="M45 194Q160 250 275 194" stroke="currentColor" opacity=".2" strokeDasharray="4 7" /><path d="M160 24V204" stroke="currentColor" opacity=".14" strokeDasharray="3 7" /><path d="M120 24H200" stroke="currentColor" strokeWidth="3" /><g className={`pendulum-swing ${playing ? '' : 'paused'}`} style={{ '--swing-duration': `${Math.max(1.1, Number(period) || 2)}s` }}><path d={`M160 28L160 ${y}`} stroke="currentColor" strokeWidth="2.5" /><circle cx="160" cy={y} r="17" fill="var(--accent-warm)" /><circle cx="160" cy={y} r="26" stroke="var(--accent-warm)" opacity=".25" /></g><circle cx="160" cy="28" r="6" fill="currentColor" /><text x="20" y="28" fill="currentColor" opacity=".55" fontSize="11">SMALL ANGLE MODEL</text><text x="224" y="214" fill="currentColor" opacity=".65" fontSize="12">L = {length.toFixed(1)} m</text></svg><div className="graphic-caption"><span>最高点 · 势能</span><span>平衡位置 · 动能</span></div></div>
}

function OdsGrid({ highlight = false }) {
  const rows = [
    ['A01', '42', '0.61', '2.8', '23:00'],
    ['A02', '28', '0.48', '3.4', '23:00'],
    ['A03', '67', '0.72', '1.9', '23:00'],
    ['A04', '35', '0.55', '3.1', '23:00'],
    ['A05', '71', '0.68', '1.7', '23:00'],
    ['A06', '19', '0.39', '3.8', '23:00'],
  ]
  return <div className="ods-wrap"><div className="ods-toolbar"><span><Sheet size={16} />Sheet1</span><Badge>ODS V1</Badge><span>合成观测数据</span></div><div className="table-scroll"><table className="ods-grid"><thead><tr><th></th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th></tr></thead><tbody><tr><th>1</th><td>街区</td><td>绿地率%</td><td>植被指数</td><td>夜间温差℃</td><td>时间</td></tr>{rows.map((row, index) => <tr key={row[0]}><th>{index + 2}</th>{row.map((cell, cellIndex) => <td key={cellIndex} className={highlight && index === 5 && cellIndex === 1 ? 'highlight-cell' : ''}>{cell}{highlight && index === 5 && cellIndex === 1 && <span className="cell-anchor">B7<Link2 size={11} /></span>}</td>)}</tr>)}</tbody></table></div></div>
}

function KnowledgeGraph({ onOpen }) {
  const nodes = [
    { x: 340, y: 160, r: 48, label: '单摆周期', type: 'main' },
    { x: 160, y: 95, r: 34, label: '能量守恒', type: 'human' },
    { x: 165, y: 250, r: 32, label: '简谐运动', type: 'human' },
    { x: 515, y: 80, r: 33, label: '钟摆计时', type: 'imported' },
    { x: 535, y: 230, r: 35, label: '重力加速度', type: 'human' },
    { x: 350, y: 305, r: 28, label: '待确认引用', type: 'unresolved' },
  ]
  return <div className="graph-layout"><section className="graph-canvas"><div className="graph-toolbar"><div><Badge tone="teal">局部图谱</Badge><span>固定关系，不是 GraphRAG 推断</span></div><Button icon={Network}>画布视图</Button></div><svg viewBox="0 0 700 390" role="img" aria-label="单摆周期局部知识图谱"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="currentColor" /></marker></defs>{[[0,1],[0,2],[0,3],[0,4],[0,5],[1,2]].map(([a,b], i) => <line key={i} x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y} className={`graph-edge edge-${i}`} markerEnd={i === 5 ? 'url(#arrow)' : undefined} />)}{nodes.map((node) => <g key={node.label} className={`graph-node ${node.type}`} onClick={node.type === 'main' ? onOpen : undefined} role={node.type === 'main' ? 'button' : undefined} tabIndex={node.type === 'main' ? 0 : undefined} onKeyDown={(event) => node.type === 'main' && event.key === 'Enter' && onOpen()}><circle cx={node.x} cy={node.y} r={node.r} /><text x={node.x} y={node.y + 4} textAnchor="middle">{node.label}</text></g>)}</svg><div className="graph-legend"><span><i className="human" />人工确认</span><span><i className="imported" />导入关系</span><span><i className="unresolved" />未解决引用</span></div></section><aside className="graph-aside"><Network size={24} /><h3>关系有来源</h3><p>人工、导入与 AI 推断关系必须分开。本图只展示人工与导入样本。</p><div className="setting-line"><span>双链</span><strong>6</strong></div><div className="setting-line"><span>反链</span><strong>4</strong></div><div className="setting-line"><span>未解决引用</span><strong>1</strong></div><Button icon={PanelRightClose} onClick={onOpen}>打开中心知识</Button><div className="future-note"><Layers3 size={16} />JSON Canvas 静态投影 ≠ 原生画布编辑</div></aside></div>
}

function AiStatus({ status }) {
  const map = { candidate: ['候选', 'ochre'], authorized: ['已授权', 'teal'], revoked: ['已撤权', 'warm'] }
  const [label, tone] = map[status] || map.candidate
  return <Badge tone={tone}>{label}</Badge>
}

export default App
