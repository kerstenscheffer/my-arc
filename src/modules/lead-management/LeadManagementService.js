// src/modules/lead-management/LeadManagementService.js
// EXTENDED VERSION with Kanban Board + Activity Tracking + Lead Names + WARM-UP SYSTEM + STALE DETECTION
// FIXED: Stale section detection now properly identifies all 3 stale sections
// v7.1: Expanded stale exclusions — sale, ghost, snooze sections all excluded
import DatabaseService from '../../services/DatabaseService'
import { pauzeSchuif } from './betaalPauze'

// "Dead" outcome sections — when a lead lands here, it does NOT count as a
// funnel progression in any of the stats endpoints. Without this list, a
// section titled "Sale verloren" would match the 'sale' keyword and bump
// the sales count.
const NEGATIVE_FUNNEL_WORDS = [
  'verloren', 'lost', 'afgewezen',
  'ghost', 'geghost',
  'no show', 'no-show', 'noshow',
  'unqualified',
]

import { teamCoachIds } from './teamCoaches'

// De kalenderdag zoals jij hem ziet, niet zoals UTC hem ziet.
//
// `new Date(x).toISOString().split('T')[0]` lijkt de datum te geven maar rekent
// eerst om naar UTC. In de zomer loopt Nederland twee uur voor, dus wordt
// donderdag 00:00 hier woensdag 22:00 daar — en schoof een hele dagkolom een
// dag op. Zo stond het geld van woensdag op donderdag.
const lokaleDag = (d) => {
  const x = d instanceof Date ? d : new Date(d)
  if (isNaN(x.getTime())) return String(d).slice(0, 10)
  const p = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`
}

// Partner-aandeel (%) voor een verlenging die zonder percentage is geboekt.
// Zelfde standaard als SaleForm en TrajectModal.
const STANDAARD_PARTNER_PCT = 50

// Kolommen die een kaart op het leadbord nodig heeft. Slank i.p.v. `select *`:
// de zware jsonb-kolommen (dm_node_history, sales_call_notes) blijven weg; de
// detail-modal haalt de volledige lead apart op.
const BORD_KOLOMMEN = `
  id, first_name, last_name, email, phone, status, lead_source,
  created_at, last_contacted_at, last_touched, contacted_today_date,
  last_followup_sent_at, last_dm_interaction, current_dm_node,
  coach_id, team_id, deleted_at, notes, reply_count, first_reply_at,
  is_snoozed, campaign_id, followup_count, lead_temperature,
  lead_magnets_shared, outreach_campaign_id, source_lead_magnet_id,
  previous_section_color, previous_section_id, previous_section_title,
  qual_goal_checked, qual_pain_checked, qual_urgency_checked, qual_open_checked, gender,
  manychat_antwoord, manychat_antwoord_at,
  tool_ingevuld_at, tool_lead_id, gekoppelde_lead_id,
  source_lead_magnet:lead_magnets!call_leads_source_lead_magnet_id_fkey(id, name),
  outreach_campaign:outreach_campaigns!call_leads_outreach_campaign_id_fkey(id, name, variant_tag)
`

class LeadManagementService {
  constructor() {
    this.db = DatabaseService
  }

  // ============================================================================
  // CRUD OPERATIONS
  // ============================================================================

async createLead(leadData) {
  try {
    // Defensive: filter out string "null"/"undefined" that have been seen
    // coming from upstream when the auth session is stale. A bare ||-fallback
    // doesn't catch them because non-empty strings are truthy.
    const cleanUuid = (v) => {
      if (typeof v !== 'string') return v || null
      if (v === 'null' || v === 'undefined' || v.trim() === '') return null
      return v
    }
    const insertData = {
      first_name: leadData.firstName || leadData.name?.split(' ')[0] || '',
      last_name: leadData.lastName || leadData.name?.split(' ').slice(1).join(' ') || '',
      email: leadData.email || null,
      phone: leadData.phone || null,
      lead_source: leadData.source || 'manual',
      coach_id: cleanUuid(leadData.coachId),
      notes: leadData.notes || null,
      // scrape_campaigns reference (legacy)
      campaign_id: cleanUuid(leadData.campaignId),
      // outreach_campaigns reference (new attribution model)
      outreach_campaign_id: cleanUuid(leadData.outreachCampaignId),
      // lead magnet attribution (FK + mirror naar de legacy text[] zodat de
      // kaart-banner en LeadDetailModalV2 'm direct tonen).
      source_lead_magnet_id: cleanUuid(leadData.sourceLeadMagnetId),
      lead_magnets_shared: Array.isArray(leadData.leadMagnetsShared) && leadData.leadMagnetsShared.length
        ? leadData.leadMagnetsShared : null,
      utm_source: leadData.utmSource || null,
      utm_medium: leadData.utmMedium || null,
      utm_campaign: leadData.utmCampaign || null,
      referrer_url: leadData.referrerUrl || null,
      team_id: cleanUuid(leadData.teamId),
      last_touched: new Date().toISOString()
    }

    // Team-tagging: een nieuwe lead krijgt de team_id van de coach, zodat álle
    // teamleden hem via RLS (is_team_member) zien. Zonder dit blijft de lead
    // alleen zichtbaar voor de maker (coach_id = auth.uid()) — precies waarom
    // de andere coach z'n leads niet kon inzien.
    if (!insertData.team_id && insertData.coach_id) {
      const { data: membership } = await this.db.supabase
        .from('coach_team_members')
        .select('team_id')
        .eq('coach_id', insertData.coach_id)
        .limit(1)
        .maybeSingle()
      if (membership?.team_id) insertData.team_id = membership.team_id
    }

    let { data, error } = await this.db.supabase
      .from('call_leads')
      .insert(insertData)
      .select()
      .single()

    // FK retries — if the caller passed a campaign id that's been deleted or
    // archived (e.g. stale in-memory state after a delete in the logger modal),
    // drop the offending ref and retry rather than failing the whole create.
    if (error?.code === '23503') {
      const msg = error.message || ''
      let retried = false
      if (msg.includes('outreach_campaign_id') && insertData.outreach_campaign_id) {
        console.warn('⚠️  outreach_campaign_id FK invalid, retrying without it:', insertData.outreach_campaign_id)
        insertData.outreach_campaign_id = null
        retried = true
      }
      if (msg.includes('campaign_id_fkey') && !msg.includes('outreach_') && insertData.campaign_id) {
        console.warn('⚠️  campaign_id FK invalid, retrying without it:', insertData.campaign_id)
        insertData.campaign_id = null
        retried = true
      }
      if (msg.includes('source_lead_magnet_id') && insertData.source_lead_magnet_id) {
        console.warn('⚠️  source_lead_magnet_id FK invalid, retrying without it:', insertData.source_lead_magnet_id)
        insertData.source_lead_magnet_id = null
        retried = true
      }
      if (retried) {
        ;({ data, error } = await this.db.supabase
          .from('call_leads')
          .insert(insertData)
          .select()
          .single())
      }
    }

    if (error) throw error
    return data
  } catch (error) {
    console.error('❌ Create lead failed:', error)
    throw error
  }
}

  async getLeads(coachId, filters = {}) {
    try {
      let query = this.db.supabase
        .from('call_leads')
        .select(`
          *,
          lead_notes:lead_notes(count),
          source_lead_magnet:lead_magnets!call_leads_source_lead_magnet_id_fkey(id, name),
          outreach_campaign:outreach_campaigns!call_leads_outreach_campaign_id_fkey(id, name, variant_tag)
        `)
        // Geen coach_id filter — RLS bepaalt de toegang (team-membership of eigen leads).
        // Voorheen: .or(`coach_id.eq.${coachId},coach_id.is.null`)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })

      if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status)
      if (filters.priority && filters.priority !== 'all') query = query.eq('priority', filters.priority)
      if (filters.search) query = query.or(`first_name.ilike.%${filters.search}%,last_name.ilike.%${filters.search}%,email.ilike.%${filters.search}%`)
      if (filters.limit) query = query.limit(filters.limit)

      const { data, error } = await query
      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get leads failed:', error)
      return []
    }
  }

async updateLead(leadId, updates, coachId = null) {
  try {
    if (updates.status === 'contacted' && !updates.last_contacted_at) {
      updates.last_contacted_at = new Date().toISOString()
    }
    updates.last_touched = new Date().toISOString()

    // First-reply stamp: when reply_count is being bumped from 0 to >0
    // and we haven't already stamped first_reply_at, set it to now. This
    // is the metric-grade signal — "lead responded to outreach" — versus
    // reply_count itself which tracks every back-and-forth message and
    // is therefore conversation-volume, not response-rate.
    // Bij elke wijziging van reply_count: bepaal het verschil (delta) t.o.v.
    // de huidige waarde, zodat we élke losse reactie kunnen loggen (niet alleen
    // de eerste). Ook de first_reply_at-stempel hangt hieraan.
    let replyDelta = 0
    if (updates.reply_count !== undefined) {
      const newCount = Number(updates.reply_count) || 0
      const { data: cur } = await this.db.supabase
        .from('call_leads')
        .select('reply_count, first_reply_at')
        .eq('id', leadId).single()
      const oldCount = Number(cur?.reply_count) || 0
      replyDelta = newCount - oldCount
      if (updates.first_reply_at === undefined) {
        if (newCount > 0) {
          if (cur && (!cur.first_reply_at) && oldCount === 0) {
            updates.first_reply_at = new Date().toISOString()
          }
        } else {
          // Coach clicked the counter back down to 0 — clear the stamp so
          // a future first-click is again counted as a fresh response.
          updates.first_reply_at = null
        }
      }
      // NIEUWE REGEL: elke reactie (+1) reset de opvolg-teller naar 0. Een
      // reactie betekent dat de lead reageerde, dus het "achterna zitten"
      // (followup_count) begint weer bij 0. Alleen bij een positieve delta.
      if (replyDelta > 0) {
        if (updates.followup_count === undefined) updates.followup_count = 0
        if (updates.last_followup_sent_at === undefined) updates.last_followup_sent_at = null
      }
    }

    const { data, error } = await this.db.supabase
      .from('call_leads')
      .update(updates)
      .eq('id', leadId)
      .select()
      .single()

    if (error) throw error

    // Campagne gewijzigd? Leg de koppeling vast in de historie: de oude
    // koppeling sluit (met de opvolg-stand erin), de nieuwe gaat open. Zo
    // veranderen de cijfers van de vorige campagne niet meer. Best-effort.
    if (updates.outreach_campaign_id) {
      try {
        await this.tagLeadCampaign(
          leadId,
          updates.outreach_campaign_id,
          updates.campaign_message_sent_at || new Date().toISOString(),
        )
      } catch (e) { console.warn('campagne-koppeling loggen mislukt:', e?.message) }
    }

    // Log de losse reactie (élke +/- klik) met een timestamp. Best-effort:
    // een fout hier mag het bijwerken van de lead nooit breken.
    if (replyDelta !== 0) {
      try {
        await this.db.supabase.from('lead_reaction_events').insert({
          lead_id: leadId,
          coach_id: data?.coach_id || coachId || null,
          delta: replyDelta,
        })
      } catch (e) { console.warn('reaction event log failed:', e?.message) }
    }

    const shouldRestore = (
      updates.reply_count !== undefined || 
      updates.contacted_today_date !== undefined
    )
    
    if (shouldRestore && coachId) {
      const restoreResult = await this.restoreFromStaleIfNeeded(leadId, coachId)

      // Reactie (+1) op een lead die uit de "Follow up stil"-sectie wordt
      // teruggezet: de lead heeft gereageerd, dus de opvolg-teller (= hoe vaak
      // achterna gezeten zónder reactie) hoort terug naar 0. De verplaatsing
      // naar insta-dm regelt restoreFromStaleIfNeeded al; dit reset alleen de count.
      let resetFollowupCount = false
      if (restoreResult.restored && replyDelta > 0 && this.isFollowupStilSectionTitle(restoreResult.restoredFrom)) {
        try {
          await this.db.supabase
            .from('call_leads')
            .update({ followup_count: 0, last_followup_sent_at: null })
            .eq('id', leadId)
          resetFollowupCount = true
        } catch (e) { console.warn('followup_count reset failed:', e?.message) }
      }

      return {
        ...data,
        followup_count: resetFollowupCount ? 0 : data.followup_count,
        followupReset: resetFollowupCount,
        restored: restoreResult.restored,
        restoredTo: restoreResult.restoredTo
      }
    }

    return data
  } catch (error) {
    console.error('❌ Update lead failed:', error)
    throw error
  }
} 

async deleteLead(leadId, softDelete = true) {
  try {
    if (softDelete) {
      const { data, error } = await this.db.supabase
        .from('call_leads')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', leadId)
        .select()
        .single()
      
      if (error) throw error
      
      await this.db.supabase
        .from('lead_section_items')
        .delete()
        .eq('lead_id', leadId)
      
      return data
    } else {
      await this.db.supabase
        .from('lead_section_items')
        .delete()
        .eq('lead_id', leadId)
      
      const { error } = await this.db.supabase
        .from('call_leads')
        .delete()
        .eq('id', leadId)
      
      if (error) throw error
      return true
    }
  } catch (error) {
    console.error('❌ Delete lead failed:', error)
    throw error
  }
}

  // ============================================================================
  // WARM-UP LEAD SYSTEM
  // ============================================================================

async getWarmUpBoard(coachId) {
  try {
    const today = new Date().toISOString().split('T')[0]

    const { data, error } = await this.db.supabase
      .from('warm_up_leads')
      .select('*')
      .eq('coach_id', coachId)
      .order('created_at', { ascending: true })

    if (error) throw error

    const phases = [
      { id: 0, title: 'Nieuw', color: '#6b7280' },
      { id: 1, title: '1 Interactie', color: '#f59e0b' },
      { id: 2, title: '2 Interacties', color: '#3b82f6' },
      { id: 3, title: 'Klaar voor DM', color: '#8b5cf6' },
      { id: 4, title: 'DM Gestuurd', color: '#10b981' }
    ]

    const board = phases.map(phase => {
      const phaseLeads = (data || [])
        .filter(lead => lead.phase === phase.id)
        .map(lead => {
          const interactedToday = lead.last_interaction_date === today
          return {
            ...lead,
            isLocked: interactedToday,
            interactedToday: interactedToday
          }
        })
        .sort((a, b) => (a.interactedToday && !b.interactedToday) ? 1 : (!a.interactedToday && b.interactedToday) ? -1 : 0)

      return {
        ...phase,
        leads: phaseLeads,
        activeCount: phaseLeads.filter(l => !l.interactedToday).length,
        lockedCount: phaseLeads.filter(l => l.interactedToday).length
      }
    })

    return board
  } catch (error) {
    console.error('❌ Get warm-up board failed:', error)
    return []
  }
}

async createWarmUpLead(coachId, leadData) {
  try {
    const { data, error } = await this.db.supabase
      .from('warm_up_leads')
      .insert({
        coach_id: coachId,
        instagram_handle: leadData.instagramHandle,
        notes: leadData.notes || null,
        source: leadData.source || null,
        campaign_id: leadData.campaignId || null,
        phase: 0,
        last_interaction_date: null
      })
      .select()
      .single()

    if (error) throw error
    return data
  } catch (error) {
    console.error('❌ Create warm-up lead failed:', error)
    throw error
  }
}

  async logWarmUpInteraction(leadId) {
    try {
      const today = new Date().toISOString().split('T')[0]

      const { data: current, error: fetchError } = await this.db.supabase
        .from('warm_up_leads')
        .select('phase, last_interaction_date')
        .eq('id', leadId)
        .single()

      if (fetchError) throw fetchError
      if (current.last_interaction_date === today) {
        return { success: false, reason: 'already_interacted' }
      }

      const newPhase = Math.min(current.phase + 1, 4)

      const { data, error } = await this.db.supabase
        .from('warm_up_leads')
        .update({ phase: newPhase, last_interaction_date: today })
        .eq('id', leadId)
        .select()
        .single()

      if (error) throw error
      return { success: true, lead: data, previousPhase: current.phase, newPhase }
    } catch (error) {
      console.error('❌ Log warm-up interaction failed:', error)
      throw error
    }
  }

async convertWarmUpToLead(warmUpLeadId, sectionId = null, coachId) {
  try {
    const { data: warmUpLead, error: fetchError } = await this.db.supabase
      .from('warm_up_leads')
      .select('*')
      .eq('id', warmUpLeadId)
      .single()

    if (fetchError) throw fetchError

    const newLead = await this.createLead({
      firstName: warmUpLead.instagram_handle,
      source: 'instagram_warmup',
      notes: `Instagram: @${warmUpLead.instagram_handle}\nBron: ${warmUpLead.source || 'Direct'}\n${warmUpLead.notes || ''}`,
      coachId,
      campaignId: warmUpLead.campaign_id
    })

    let targetSectionId = sectionId

    if (!targetSectionId || targetSectionId === 'unassigned') {
      const sections = await this.getSections(coachId)
      const INSTAGRAM_PATTERNS = ['instagram', 'insta', 'dm', 'bericht']
      const instagramSection = sections.find(s => 
        INSTAGRAM_PATTERNS.some(pattern => (s.title || '').toLowerCase().includes(pattern))
      )
      
      if (instagramSection) {
        targetSectionId = instagramSection.id
      }
    }

    if (targetSectionId && targetSectionId !== 'unassigned') {
      await this.moveLeadToSection(newLead.id, targetSectionId, 0, coachId)
    }

    await this.db.supabase.from('warm_up_leads').delete().eq('id', warmUpLeadId)
    return newLead
  } catch (error) {
    console.error('❌ Convert warm-up lead failed:', error)
    throw error
  }
}

  async deleteWarmUpLead(leadId) {
    try {
      const { error } = await this.db.supabase.from('warm_up_leads').delete().eq('id', leadId)
      if (error) throw error
      return true
    } catch (error) {
      console.error('❌ Delete warm-up lead failed:', error)
      throw error
    }
  }

  async updateWarmUpLead(leadId, updates) {
    try {
      const { data, error } = await this.db.supabase
        .from('warm_up_leads')
        .update({ instagram_handle: updates.instagramHandle, notes: updates.notes, source: updates.source })
        .eq('id', leadId)
        .select()
        .single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Update warm-up lead failed:', error)
      throw error
    }
  }

  async getWarmUpTodayStats(coachId) {
    try {
      const today = new Date().toISOString().split('T')[0]
      const { data, error } = await this.db.supabase
        .from('warm_up_leads')
        .select('phase, last_interaction_date')
        .eq('coach_id', coachId)

      if (error) throw error

      const stats = { total: data?.length || 0, byPhase: [0, 0, 0, 0, 0], interactedToday: 0, pendingToday: 0 }
      data?.forEach(lead => {
        stats.byPhase[lead.phase]++
        if (lead.last_interaction_date === today) stats.interactedToday++
        else if (lead.phase < 4) stats.pendingToday++
      })

      return stats
    } catch (error) {
      console.error('❌ Get warm-up stats failed:', error)
      return { total: 0, byPhase: [0, 0, 0, 0, 0], interactedToday: 0, pendingToday: 0 }
    }
  }

  // ============================================================================
  // KANBAN BOARD METHODS
  // ============================================================================

  // Idempotente aanmaak voor systeem-secties (Snooze, Follow up stil). Checkt
  // EERST in de DB of er al een sectie met deze titel bestaat voor deze coach —
  // pas als die er niet is wordt er aangemaakt. Zo voorkomen we duplicaten door
  // races of een hapering in het laden (de auto-create in de kanban vuurde
  // anders zodra de sectie niet in de zojuist geladen lijst zat).
  async ensureSystemSection(coachId, sectionData) {
    try {
      const title = sectionData.title
      // Bestaat 'ie al (case-insensitive) voor deze coach? Dan die teruggeven.
      const { data: existing } = await this.db.supabase
        .from('lead_sections')
        .select('*')
        .eq('coach_id', coachId)
        .ilike('title', title)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (existing) return existing
      return await this.createSection(coachId, sectionData)
    } catch (error) {
      console.error('❌ ensureSystemSection failed:', error)
      throw error
    }
  }

  async createSection(coachId, sectionData) {
    try {
      // Nieuwe secties krijgen de team_id van de coach (eerste lidmaatschap).
      // Daardoor zien alle teamleden de nieuwe kolom automatisch.
      let teamId = sectionData.teamId || null
      if (!teamId && coachId) {
        const { data: membership } = await this.db.supabase
          .from('coach_team_members')
          .select('team_id')
          .eq('coach_id', coachId)
          .limit(1)
          .maybeSingle()
        teamId = membership?.team_id || null
      }

      const { data, error } = await this.db.supabase
        .from('lead_sections')
        .insert({
          coach_id: coachId,
          team_id: teamId,
          title: sectionData.title,
          color: sectionData.color || '#10b981',
          position: sectionData.position || 0
        })
        .select()
        .single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Create section failed:', error)
      throw error
    }
  }

  async getSections(coachId) {
    try {
      // Geen coach_id filter — RLS toont alle secties van het team waarin
      // de coach zit (plus zijn eigen oude secties).
      const { data, error } = await this.db.supabase
        .from('lead_sections')
        .select('*')
        .order('position', { ascending: true })

      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get sections failed:', error)
      return []
    }
  }

  async updateSection(sectionId, updates) {
    try {
      const { data, error } = await this.db.supabase
        .from('lead_sections')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', sectionId)
        .select()
        .single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Update section failed:', error)
      throw error
    }
  }

  async deleteSection(sectionId) {
    try {
      const { error } = await this.db.supabase.from('lead_sections').delete().eq('id', sectionId)
      if (error) throw error
      return true
    } catch (error) {
      console.error('❌ Delete section failed:', error)
      throw error
    }
  }

  // Haalt ALLE rijen op ondanks de PostgREST 1000-rijen limiet, door te
  // pagineren met .range(). `build` moet telkens een VERSE query teruggeven.
  // Haalt alle rijen op (PostgREST kapt op 1000/req). Voorheen: sequentiële
  // pagina's → bij 4000+ leads waren dat 5 round-trips achter elkaar (traag).
  // Nu: eerste pagina apart (kleine tabellen = 1 request), grotere sets in
  // PARALLELLE batches → veel minder wachttijd op netwerk-latency.
  async _fetchAllRows(build, pageSize = 1000, parallel = 6) {
    const first = await build().range(0, pageSize - 1)
    if (first.error) { console.error('❌ _fetchAllRows error:', first.error.message); return [] }
    let out = first.data || []
    if (out.length < pageSize) return out // alles paste in 1 request

    let base = pageSize
    while (true) {
      const reqs = []
      for (let i = 0; i < parallel; i++) {
        const from = base + i * pageSize
        reqs.push(build().range(from, from + pageSize - 1))
      }
      const results = await Promise.all(reqs)
      let full = 0
      for (const { data, error } of results) {
        if (error) { console.error('❌ _fetchAllRows error:', error.message); return out }
        out = out.concat(data || [])
        if ((data?.length || 0) === pageSize) full++
      }
      if (full < parallel) break // laatste batch bevatte een niet-volle pagina → klaar
      base += parallel * pageSize
    }
    return out
  }

  // Zoeken op naam/e-mail/notitie, server-side en geïndexeerd (trigram).
  // Geeft per treffer meteen de sectie mee, dus één round trip i.p.v. twee.
  // Bewust GEEN coach_id-filter: RLS bepaalt de zichtbaarheid, net als bij het
  // bord. De oude client-side variant filterde wél op coach_id en vond daardoor
  // team-leads en leads zonder coach niet, terwijl het bord ze wel toont.
  async searchLeads(query, limit = 10) {
    const q = (query || '').trim()
    if (!q) return []
    try {
      const { data, error } = await this.db.supabase
        .rpc('search_leads', { p_query: q, p_limit: limit })
      if (error) throw error
      // Naar de vorm die het bord al gebruikt voor zoekresultaten.
      return (data || []).map(l => ({
        ...l,
        sectionId: l.section_id || null,
        sectionTitle: l.section_title || 'Niet toegewezen',
        sectionColor: l.section_color || '#6b7280',
      }))
    } catch (error) {
      console.error('❌ Lead search failed:', error)
      return []
    }
  }

  // Licht bord: één RPC die per sectie het TOTAAL-aantal geeft + alleen de
  // eerste `perSection` leads. Vervangt het binnenhalen van de complete
  // call_leads-tabel (~6.4 MB bij 6.2k leads) door ~210 kB, en 15+ HTTP-requests
  // door 1. De teller per sectie komt uit de database, dus "+N meer" blijft
  // kloppen zonder dat de rest geladen is.
  //
  // Let op: `section.leads` is hier BEWUST onvolledig. Alles wat over álle leads
  // moet redeneren (client-side filteren/zoeken over het hele bord) hoort via
  // getSectionLeads() bij te laden of server-side te gebeuren.
  async getKanbanBoardLight(coachId, perSection = 10, { metVrouwen = true } = {}) {
    try {
      const { data, error } = await this.db.supabase
        .rpc('get_kanban_board_light', { p_per_section: perSection, p_met_vrouwen: metVrouwen })
      if (error) throw error
      const sections = (data?.sections || []).map(({ lead_count, ...s }) => ({
        ...s,
        leads: s.leads || [],
        leadCount: lead_count || 0,
        // Zolang dit false is heeft de sectie meer leads dan er geladen zijn.
        leadsComplete: (s.leads || []).length >= (lead_count || 0),
      }))
      const un = data?.unassigned || { lead_count: 0, leads: [] }
      sections.push({
        id: 'unassigned', title: 'Niet toegewezen', color: '#6b7280', position: 9999,
        leads: un.leads || [], leadCount: un.lead_count || 0,
        leadsComplete: (un.leads || []).length >= (un.lead_count || 0),
      })
      return sections
    } catch (error) {
      console.error('❌ Get kanban board (light) failed:', error)
      return []
    }
  }

  // Lui bord (23 okt 2026): secties tot `drempel` leads komen volledig mee, net
  // als secties in `open`. Grotere secties krijgen alleen hun aantal en
  // `gesloten: true`; die laad je pas met getBoardSectie() als je ze opent.
  // Zelfde vorm als getKanbanBoard, dus de rest van het bord werkt ongewijzigd.
  async getKanbanBoardLui(coachId, { metVrouwen = false, drempel = 250, open = [] } = {}) {
    const { data, error } = await this.db.supabase
      .rpc('get_kanban_board_lui', { p_drempel: drempel, p_met_vrouwen: metVrouwen, p_open: open.filter(id => id !== 'unassigned') })
    if (error) throw error
    const sections = (data?.sections || []).map(({ lead_count, ...s }) => {
      const leads = s.leads || []
      return { ...s, leads, leadCount: lead_count || 0, gesloten: leads.length < (lead_count || 0) }
    })
    const un = data?.unassigned || { lead_count: 0, leads: [] }
    const unLeads = un.leads || []
    sections.push({
      id: 'unassigned', title: 'Niet toegewezen', color: '#6b7280', position: 9999,
      leads: unLeads, leadCount: un.lead_count || 0, gesloten: unLeads.length < (un.lead_count || 0),
    })
    return sections
  }

  // Alle leads van één sectie, voor de knop "Open sectie". 'unassigned' = Niet toegewezen.
  async getBoardSectie(sectionId, { metVrouwen = false } = {}) {
    const { data, error } = await this.db.supabase
      .rpc('get_board_sectie', { p_section_id: sectionId === 'unassigned' ? null : sectionId, p_met_vrouwen: metVrouwen })
    if (error) throw error
    return data || []
  }

  // Eén lead in bordvorm (kaart + sectie-positie). Voor een zoektreffer in een
  // gesloten sectie: die kaart tonen zonder de hele sectie op te halen.
  async getBoardLead(leadId) {
    const [{ data: lead, error }, { data: item }] = await Promise.all([
      this.db.supabase.from('call_leads').select(BORD_KOLOMMEN).eq('id', leadId).single(),
      this.db.supabase.from('lead_section_items')
        .select('position, previous_section_id, previous_section_title, previous_section_color, moved_to_stale_at')
        .eq('lead_id', leadId).maybeSingle(),
    ])
    if (error) throw error
    return { ...lead, ...(item || {}) }
  }

  // Volgende hap leads van één sectie — voor "toon meer" zonder het bord te herladen.
  async getSectionLeads(sectionId, offset = 0, limit = 50) {
    try {
      const { data, error } = await this.db.supabase
        .rpc('get_section_leads', { p_section_id: sectionId, p_offset: offset, p_limit: limit })
      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get section leads failed:', error)
      return []
    }
  }

  // `metVrouwen = false` laat vrouwelijke leads uit de query. Dat scheelt
  // payload bij het openen van het bord. Let op: het filtert op de kolom
  // gender, en die is bij het merendeel van de leads leeg — die komen dus
  // gewoon mee. Alleen expliciet als 'female' gemarkeerde leads blijven weg.
  async getKanbanBoard(coachId, { metVrouwen = false } = {}) {
    try {
      // Drie onafhankelijke queries parallel uitvoeren i.p.v. sequentieel.
      // Voorheen: sections → sectionItems → allLeads (3 round trips achter elkaar).
      // Nu: alle drie tegelijk → load time ~ langzaamste van de drie queries.
      const [sections, sectionItems, allLeads] = await Promise.all([
        this.getSections(coachId),
        // BELANGRIJK: gepagineerd ophalen. PostgREST geeft standaard max. 1000
        // rijen per query terug. Met >1000 leads/koppelingen viel een deel van de
        // section-links weg → die leads belandden onterecht in "Niet toegewezen".
        this._fetchAllRows(() => this.db.supabase
          .from('lead_section_items')
          .select('lead_id, section_id, position, previous_section_id, previous_section_title, previous_section_color, moved_to_stale_at')),
        this._fetchAllRows(() => { const q = this.db.supabase
          .from('call_leads')
          // Slanke selectie i.p.v. `select *`: alleen de kolommen die de kaart +
          // bord-logica gebruiken. De zware jsonb-kolommen (dm_node_history,
          // sales_call_notes) en ongebruikte vrije-tekstvelden vielen weg → veel
          // kleinere payload voor 4000+ leads. De detail-modal haalt de volledige
          // lead apart op, dus niks gaat verloren.
          .select(BORD_KOLOMMEN)
          // Geen coach_id filter — RLS bepaalt de toegang (team-membership of eigen leads).
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          // Vrouwen standaard overslaan. Bewust `or(gender.is.null, ...)` en
          // niet simpelweg neq('gender','female'): in SQL is NULL <> 'female'
          // niet waar, dus neq zou ook de 4193 leads zónder geslacht wegfilteren
          // — dan hou je er 981 van de 6894 over in plaats van 5174.
          return metVrouwen ? q : q.or('gender.is.null,gender.neq.female')
        })
      ])
      const leadMap = new Map((allLeads || []).map(lead => [lead.id, lead]))
      const assignedLeadIds = new Set((sectionItems || []).map(item => item.lead_id))

      const board = sections.map(section => {
        const sectionLeads = (sectionItems || [])
          .filter(item => item.section_id === section.id)
          .map(item => {
            const lead = leadMap.get(item.lead_id)
            if (!lead) return null
            return {
              ...lead,
              position: item.position,
              previous_section_id: item.previous_section_id,
              previous_section_title: item.previous_section_title,
              previous_section_color: item.previous_section_color,
              moved_to_stale_at: item.moved_to_stale_at
            }
          })
          .filter(lead => lead?.id)
          .sort((a, b) => a.position - b.position)
        return { ...section, leads: sectionLeads }
      })

      const unassignedLeads = (allLeads || []).filter(lead => !assignedLeadIds.has(lead.id))
      board.push({ id: 'unassigned', title: 'Niet toegewezen', color: '#6b7280', position: 9999, leads: unassignedLeads })

      return board
    } catch (error) {
      console.error('❌ Get kanban board failed:', error)
      return []
    }
  }

  // ============================================================================
  // MOVEMENT TRACKING - WITH LEAD NAMES + STALE DETECTION
  // ============================================================================

  // Is dit een sale-sectie (gewonnen) of een sale-verloren-sectie? Zelfde
  // woordenlijsten als het bord gebruikt.
  _isSaleTitel(titel) {
    const t = (titel || '').toLowerCase()
    const JA = ['sale', 'verkocht', 'klant', 'client', 'gewonnen', 'won', 'deal']
    const NEE = ['verloren', 'lost', 'no show', 'no-show', 'noshow', 'afgehaakt', 'geannuleerd', 'refund', 'afgewezen', 'geweigerd', 'call']
    return JA.some(w => t.includes(w)) && !NEE.some(w => t.includes(w))
  }
  _isSaleVerlorenTitel(titel) {
    const t = (titel || '').toLowerCase()
    return (t.includes('verloren') || t.includes('lost')) && !t.includes('afgewezen')
  }
  // Zelfde woorden als isScheduledSectionTitle op het bord.
  _isSalesCallTitel(titel) {
    const t = (titel || '').toLowerCase()
    const NEE = ['verloren', 'lost', 'no show', 'no-show', 'noshow', 'afgewezen', 'geweigerd']
    return ['sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting'].some(w => t.includes(w))
      && !NEE.some(w => t.includes(w))
  }
  // Wat zegt de doelsectie over de call? false = niet gevoerd, true = gevoerd,
  // null = niets.
  _callUitkomstVanSectie(titel) {
    const t = (titel || '').toLowerCase()
    if (/no.?show/.test(t) || ['afgewezen', 'geweigerd', 'rejected'].some(w => t.includes(w))) return false
    if (this._isSaleTitel(titel) || this._isSaleVerlorenTitel(titel)) return true
    return null
  }

  // Vult call_happened in op de laatste Sales Call-rij van de lead als de
  // doelsectie de uitkomst verraadt. Een ingevulde waarde blijft altijd staan.
  // De verplaatsing zelf is dan al gelukt, dus een fout hier mag die niet breken.
  async _vulCallUitkomstIn(leadId, naarTitel) {
    const uitkomst = this._callUitkomstVanSectie(naarTitel)
    if (uitkomst === null) return
    try {
      const { data: rijen, error } = await this.db.supabase
        .from('lead_movements')
        .select('id, to_section_title, call_happened')
        .eq('lead_id', leadId)
        .not('call_date', 'is', null)
        .is('reverted_at', null)
        .order('moved_at', { ascending: false })
        .limit(25)
      if (error) throw error
      const laatste = (rijen || []).find(r => this._isSalesCallTitel(r.to_section_title))
      if (!laatste || laatste.call_happened !== null) return
      const { error: schrijfFout } = await this.db.supabase
        .from('lead_movements')
        .update({ call_happened: uitkomst })
        .eq('id', laatste.id)
        .is('call_happened', null)
      if (schrijfFout) throw schrijfFout
    } catch (e) {
      console.warn('call-uitkomst invullen mislukt:', e?.message || e)
    }
  }

  // Sleep je een lead wéér uit de Sale-kolom, dan was het geen sale.
  //
  // De stats tellen elke verplaatsing NAAR een sale-sectie binnen de periode.
  // Sleep je iemand er per ongeluk in en meteen weer uit, dan blijft die rij
  // staan en telt de sale gewoon mee: het bord laat nul sales zien en de
  // stats-balk zegt 1. Precies wat er gisteren gebeurde — 38 seconden tussen
  // heen en terug.
  //
  // We zetten dezelfde soft-stempel die de handmatige "terugdraaien" in de
  // stats-drill-down gebruikt: de rij blijft bestaan, maar valt uit de
  // tellingen. Alleen de laatste nog niet teruggedraaide sale-rij, zodat een
  // eerdere, echte sale van dezelfde lead blijft staan.
  async _draaiSaleTerugBijVertrek(leadId, vanTitel, naarTitel) {
    const vanSale = this._isSaleTitel(vanTitel)
    const vanVerloren = this._isSaleVerlorenTitel(vanTitel)
    if (!vanSale && !vanVerloren) return
    // Binnen dezelfde soort blijven (Sale → Sale) telt niet als vertrek.
    if (vanSale && this._isSaleTitel(naarTitel)) return
    if (vanVerloren && this._isSaleVerlorenTitel(naarTitel)) return

    try {
      const { data: rijen } = await this.db.supabase
        .from('lead_movements')
        .select('id, to_section_title')
        .eq('lead_id', leadId)
        .is('reverted_at', null)
        .order('moved_at', { ascending: false })
        .limit(25)
      const past = (t) => (vanSale ? this._isSaleTitel(t) : this._isSaleVerlorenTitel(t))
      const doel = (rijen || []).find(r => past(r.to_section_title))
      if (!doel) return
      await this.db.supabase
        .from('lead_movements')
        .update({ reverted_at: new Date().toISOString() })
        .eq('id', doel.id)
    } catch (e) {
      console.warn('sale terugdraaien mislukt:', e?.message || e)
    }
  }

  async moveLeadToSection(leadId, targetSectionId, targetPosition = 0, coachId = null, callDate = null, callTime = null) {
    try {
      if (targetSectionId === 'unassigned') {
        return await this.removeLeadFromSection(leadId, coachId)
      }

      const [{ data: leadData }, { data: currentItem }, { data: targetSection }] = await Promise.all([
        this.db.supabase.from('call_leads').select('first_name, last_name').eq('id', leadId).single(),
        this.db.supabase.from('lead_section_items').select('section_id, previous_section_id, previous_section_title, previous_section_color, lead_sections:section_id(id, title, color)').eq('lead_id', leadId).maybeSingle(),
        this.db.supabase.from('lead_sections').select('id, title, color').eq('id', targetSectionId).single(),
      ])

      const leadName = leadData
        ? `${leadData.first_name || ''} ${leadData.last_name || ''}`.trim() || 'Unknown'
        : 'Unknown'

      const fromSectionId = currentItem?.section_id || null
      const fromSectionTitle = currentItem?.lead_sections?.title || 'Niet toegewezen'
      const toSectionTitle = targetSection?.title || 'Unknown'

      const isCurrentStale = this.isStaleSectionByTitle(fromSectionTitle)
      const isTargetStale = this.isStaleSectionByTitle(toSectionTitle)

      let updateData = {
        section_id: targetSectionId,
        position: targetPosition,
        moved_at: new Date().toISOString()
      }

      if (isTargetStale && !isCurrentStale && currentItem?.lead_sections) {
        updateData.previous_section_id = currentItem.section_id
        updateData.previous_section_title = currentItem.lead_sections.title
        updateData.previous_section_color = currentItem.lead_sections.color
        updateData.moved_to_stale_at = new Date().toISOString()
      } else if (isTargetStale && isCurrentStale) {
        updateData.previous_section_id = currentItem?.previous_section_id
        updateData.previous_section_title = currentItem?.previous_section_title
        updateData.previous_section_color = currentItem?.previous_section_color
        updateData.moved_to_stale_at = currentItem?.moved_to_stale_at || new Date().toISOString()
      } else if (!isTargetStale && isCurrentStale) {
        updateData.previous_section_id = null
        updateData.previous_section_title = null
        updateData.previous_section_color = null
        updateData.moved_to_stale_at = null
      }

      // Upsert + last_touched update zijn onafhankelijk → parallel.
      await Promise.all([
        this.db.supabase.from('lead_section_items').upsert({ lead_id: leadId, ...updateData }, { onConflict: 'lead_id' }),
        this.db.supabase.from('call_leads').update({ last_touched: new Date().toISOString() }).eq('id', leadId),
      ])

      // Zet je een NIEUWE call-datum op een lead die al een openstaande call
      // had, dan is die oude afspraak verhuisd — geen tweede afspraak.
      //
      // Dit is de tweede weg naar een verplaatsing. De pop-up met openstaande
      // calls gaat via rescheduleScheduledCall, maar een call die nog niet
      // voorbij is verplaats je door de lead opnieuw in de ingepland-sectie te
      // zetten met een andere datum. Dan bleef de oude rij gewoon open staan,
      // met zijn eigen call_date, en telde "Calls gepland" ze allebei. Bij twee
      // leads stonden er zo twee afspraken in dezelfde week terwijl het er één
      // was.
      //
      // Alleen rijen zonder uitkomst (call_happened is null) worden gemarkeerd.
      // Een call die al gevoerd of gemist is, is afgerond; een nieuwe afspraak
      // daarna is een écht tweede gesprek en hoort wél apart te tellen.
      if (callDate) {
        const { error: verhuisFout } = await this.db.supabase
          .from('lead_movements')
          .update({ call_happened: false, outcome_type: 'rescheduled' })
          .eq('lead_id', leadId)
          .not('call_date', 'is', null)
          .is('call_happened', null)
          .is('reverted_at', null)
        if (verhuisFout) console.warn('oude afspraak markeren mislukt:', verhuisFout.message)
      }

      await this._draaiSaleTerugBijVertrek(leadId, fromSectionTitle, toSectionTitle)

      const movementId = await this.logMovement({
        leadId, leadName, fromSectionId, fromSectionTitle,
        toSectionId: targetSectionId, toSectionTitle, coachId, callDate, callTime
      })

      // Ná logMovement: de databasetrigger mark_call_held_on_sale vult bij een
      // sale-rij de open call al in. Eerder invullen zou hem naar een oudere
      // lege call sturen, en die zou dan ten onrechte als gevoerd tellen.
      await this._vulCallUitkomstIn(leadId, toSectionTitle)

      return { success: true, leadName, fromSection: fromSectionTitle, toSection: toSectionTitle, movementId }
    } catch (error) {
      console.error('❌ Move lead to section failed:', error)
      throw error
    }
  }

  async removeLeadFromSection(leadId, coachId = null) {
    try {
      const [{ data: leadData }, { data: currentItem }] = await Promise.all([
        this.db.supabase.from('call_leads').select('first_name, last_name').eq('id', leadId).single(),
        this.db.supabase.from('lead_section_items').select('section_id, lead_sections:section_id(id, title)').eq('lead_id', leadId).maybeSingle(),
      ])

      const leadName = leadData
        ? `${leadData.first_name || ''} ${leadData.last_name || ''}`.trim() || 'Unknown'
        : 'Unknown'

      if (currentItem) {
        await this.logMovement({
          leadId, leadName,
          fromSectionId: currentItem.section_id,
          fromSectionTitle: currentItem.lead_sections?.title || 'Unknown',
          toSectionId: null, toSectionTitle: 'Niet toegewezen', coachId
        })
      }

      await Promise.all([
        this.db.supabase.from('lead_section_items').delete().eq('lead_id', leadId),
        this.db.supabase.from('call_leads').update({ last_touched: new Date().toISOString() }).eq('id', leadId),
      ])

      return true
    } catch (error) {
      console.error('❌ Remove lead from section failed:', error)
      throw error
    }
  }

  async logMovement({ leadId, leadName, fromSectionId, fromSectionTitle, toSectionId, toSectionTitle, coachId, outcomeType = null, callDate = null, callTime = null }) {
    try {
      const { data, error } = await this.db.supabase
        .from('lead_movements')
        .insert({
          lead_id: leadId, lead_name: leadName || null,
          from_section_id: fromSectionId, from_section_title: fromSectionTitle,
          to_section_id: toSectionId, to_section_title: toSectionTitle,
          coach_id: coachId, moved_at: new Date().toISOString(), outcome_type: outcomeType,
          call_date: callDate || null,
          call_time: callTime || null,
        })
        .select('id')
        .single()

      if (error) throw error
      return data?.id || null
    } catch (error) {
      console.error('❌ Log movement failed:', error)
      return null
    }
  }

  // ── INGEPLANDE CALLS ────────────────────────────────────────────────
  // Openstaande calls: leads waarvan de laatste ingepland-movement een call_date
  // heeft, nog niet is afgehandeld (call_happened = null), de lead nog in die
  // ingepland-sectie staat, én de call-datum+tijd voorbij is.
  // @param {boolean} toonToekomstig  ook leads die "denkt erover na" staan met
  //   een datum die nog niet bereikt is. Uit bij het automatisch openen (dan
  //   wil je alleen wat vandaag speelt), aan bij het handmatig openen van de
  //   knop — daar wil je élke openstaande call kunnen afronden.
  async getDueScheduledCalls(scheduledSectionIds = [], toonToekomstig = false) {
    try {
      if (!scheduledSectionIds || scheduledSectionIds.length === 0) return []
      const { data: movs, error } = await this.db.supabase
        .from('lead_movements')
        .select('id, lead_id, lead_name, to_section_id, to_section_title, call_date, call_time, moved_at, call_happened, outcome_type, followup_date')
        .in('to_section_id', scheduledSectionIds)
        .not('call_date', 'is', null)
        // Nog niet afgehandeld, óf gevoerd met "denkt erover na" — die laatste
        // hoort terug te komen op zijn eigen datum.
        .or('call_happened.is.null,outcome_type.eq.thinking')
        .is('reverted_at', null)
        .order('moved_at', { ascending: false })
      if (error) throw error
      if (!movs || movs.length === 0) return []

      // Per lead alleen de meest recente ingepland-movement.
      const latestByLead = new Map()
      for (const mv of movs) { if (!latestByLead.has(mv.lead_id)) latestByLead.set(mv.lead_id, mv) }

      // Alleen leads die NU nog in die ingepland-sectie staan.
      const leadIds = [...latestByLead.keys()]
      const { data: items } = await this.db.supabase
        .from('lead_section_items').select('lead_id, section_id').in('lead_id', leadIds)
      const currentSection = new Map((items || []).map(it => [it.lead_id, it.section_id]))

      const now = new Date()
      const vandaag = new Date().toISOString().split('T')[0]
      const due = []
      for (const [leadId, mv] of latestByLead) {
        if (currentSection.get(leadId) !== mv.to_section_id) continue
        const denktNa = mv.outcome_type === 'thinking'
        let toekomstig = false
        if (denktNa) {
          // Call is gevoerd, de lead denkt na. Pas tonen vanaf de afgesproken
          // datum — behalve als de coach de lijst zelf opent.
          if (mv.followup_date && mv.followup_date > vandaag) {
            if (!toonToekomstig) continue
            toekomstig = true
          }
        } else {
          const dt = new Date(`${mv.call_date}T${mv.call_time || '23:59'}:00`)
          if (isNaN(dt.getTime())) continue
          // Staat de call nog in de toekomst, dan hoort hij niet in de
          // automatische pop-up ("hoe ging de call?"). Opent de coach de lijst
          // zelf, dan wil hij wél elke geplande call zien: een gesprek dat
          // vandaag doorging maar morgen in de agenda staat is anders
          // onvindbaar, en dan blijft die lead eeuwig 'ingepland'.
          if (dt > now) {
            if (!toonToekomstig) continue
            toekomstig = true
          }
        }
        due.push({
          movementId: mv.id, leadId, leadName: mv.lead_name,
          sectionId: mv.to_section_id, sectionTitle: mv.to_section_title,
          callDate: mv.call_date, callTime: mv.call_time,
          denktNa, followupDate: mv.followup_date || null,
          toekomstig,
        })
      }
      // Eerst wat af te handelen is (oudste bovenaan), daarna wat nog komt
      // (eerstvolgende bovenaan).
      due.sort((a, b) => {
        if (a.toekomstig !== b.toekomstig) return a.toekomstig ? 1 : -1
        return `${a.callDate}${a.callTime || ''}`.localeCompare(`${b.callDate}${b.callTime || ''}`)
      })

      // Handmatig geopend: óók elke andere lead die nu in Sales Call staat
      // (12 nov 2026, Kersten). Zonder dit waren twee soorten onvindbaar:
      // een lead zonder datum, en een call die al op gevoerd/niet gevoerd
      // staat maar nooit een vervolg kreeg (nog steeds in de sectie). Ze komen
      // als `overig` achteraan en tellen niet mee in het rode bolletje.
      if (toonToekomstig) {
        const { data: inSectie } = await this.db.supabase
          .from('lead_section_items').select('lead_id, section_id').in('section_id', scheduledSectionIds)
        const al = new Set(due.map(d => d.leadId))
        const rest = (inSectie || []).filter(it => it.lead_id && !al.has(it.lead_id))
        if (rest.length) {
          const { data: restMovs } = await this.db.supabase
            .from('lead_movements')
            .select('id, lead_id, lead_name, to_section_id, to_section_title, call_date, call_time, moved_at, call_happened, outcome_type')
            .in('lead_id', rest.map(r => r.lead_id))
            .in('to_section_id', scheduledSectionIds)
            .is('reverted_at', null)
            .order('moved_at', { ascending: false })
          const laatste = new Map()
          for (const mv of restMovs || []) { if (!laatste.has(mv.lead_id)) laatste.set(mv.lead_id, mv) }
          for (const it of rest) {
            const mv = laatste.get(it.lead_id) || null
            due.push({
              movementId: mv?.id || null, leadId: it.lead_id, leadName: mv?.lead_name || null,
              sectionId: it.section_id, sectionTitle: mv?.to_section_title || null,
              callDate: mv?.call_date || null, callTime: mv?.call_time || null,
              denktNa: false, followupDate: null, toekomstig: false,
              overig: true,
              // geenDatum | gevoerd | nietGevoerd | open
              status: !mv?.call_date ? 'geenDatum' : mv.call_happened === true ? 'gevoerd' : mv.call_happened === false ? 'nietGevoerd' : 'open',
            })
          }
        }
      }
      return due
    } catch (e) {
      console.error('getDueScheduledCalls failed:', e)
      return []
    }
  }

  // Per lead de laatste Sales Call-rij met een call_date, als die voorbij is en
  // call_happened nog leeg is: { [leadId]: { movementId, callDate, callTime } }.
  // Bewust niet alleen op lege rijen filteren: staat er een oudere lege rij
  // onder een ingevulde nieuwere, dan valt er niets meer te vragen.
  async getCallsZonderUitkomst() {
    try {
      const { data, error } = await this.db.supabase
        .from('lead_movements')
        .select('id, lead_id, to_section_title, call_date, call_time, call_happened')
        .not('call_date', 'is', null)
        .is('reverted_at', null)
        .order('moved_at', { ascending: false })
      if (error) throw error
      const nu = new Date()
      const gezien = new Set()
      const open = {}
      for (const r of data || []) {
        if (!r.lead_id || gezien.has(r.lead_id) || !this._isSalesCallTitel(r.to_section_title)) continue
        gezien.add(r.lead_id)
        if (r.call_happened !== null) continue
        const moment = new Date(`${r.call_date}T${r.call_time || '23:59'}:00`)
        if (isNaN(moment.getTime()) || moment > nu) continue
        open[r.lead_id] = { movementId: r.id, callDate: r.call_date, callTime: r.call_time }
      }
      return open
    } catch (e) {
      console.warn('getCallsZonderUitkomst failed:', e?.message || e)
      return {}
    }
  }

  // Antwoord op "Gehouden?". Schrijft alleen op een lege rij; komt er geen rij
  // terug, dan is er niets opgeslagen.
  async zetCallGehouden(movementId, gehouden) {
    try {
      const { data, error } = await this.db.supabase
        .from('lead_movements')
        .update({ call_happened: !!gehouden })
        .eq('id', movementId)
        .is('call_happened', null)
        .select('id')
      if (error) throw error
      if (!data || data.length === 0) return { success: false, error: 'Niet opgeslagen: deze call is al ingevuld of je mist de rechten.' }
      return { success: true }
    } catch (e) {
      console.error('zetCallGehouden failed:', e)
      return { success: false, error: e.message }
    }
  }

  // Eén uitkomst wegschrijven op een call-movement.
  //
  // Met .select() erachter, en dan kijken of er echt een rij terugkomt. Dat is
  // hier geen overdaad: de update-policy op lead_movements staat alleen
  // coach_id = auth.uid() toe, dus bij de call van een teamlid raakt de update
  // nul rijen. PostgREST geeft daar GEEN fout bij — je krijgt 204 en een lege
  // lijst. De code dacht dus dat het gelukt was, terwijl er niets veranderde,
  // en de openstaande-call-pop-up bleef terugkomen zonder enige melding.
  async schrijfCallUitkomst(movementId, velden, watGingMis) {
    try {
      if (!movementId) return { success: false, error: 'Geen call meegegeven' }
      const { data, error } = await this.db.supabase
        .from('lead_movements').update(velden).eq('id', movementId).select('id')
      if (error) throw error
      if (!data || data.length === 0) {
        return { success: false, geenRechten: true,
          error: 'Deze call staat op naam van een teamlid — je kunt hem niet afhandelen.' }
      }
      return { success: true }
    } catch (e) {
      console.error(`${watGingMis} failed:`, e)
      return { success: false, error: e.message }
    }
  }

  // "Denkt erover na": de call is wél gevoerd (telt dus mee in de call-stats),
  // maar er is nog geen ja of nee. De lead blijft in de ingepland-sectie en
  // komt op followup_date vanzelf terug in de pop-up.
  async markCallThinking(movementId, followupDate) {
    try {
      return await this.schrijfCallUitkomst(movementId,
        { call_happened: true, outcome_type: 'thinking', followup_date: followupDate || null },
        'markCallThinking')
    } catch (e) {
      console.error('markCallThinking failed:', e)
      return { success: false, error: e.message }
    }
  }

  // Markeer een ingeplande call als wel/niet gevoerd (drijft de "Call gevoerd"-stat).
  async resolveScheduledCall(movementId, happened) {
    try {
      return await this.schrijfCallUitkomst(movementId,
        { call_happened: !!happened }, 'resolveScheduledCall')
    } catch (e) {
      console.error('resolveScheduledCall failed:', e)
      return { success: false, error: e.message }
    }
  }

  // Wanneer een lead direct van een sales-call-sectie naar Sale wordt gesleept
  // (buiten de due-calls popup om), zet call_happened=true op de openstaande
  // ingeplande call. Zo telt de call mee in "Call gevoerd"-stat.
  async autoResolveScheduledCallOnSale(leadId) {
    try {
      const { error } = await this.db.supabase
        .from('lead_movements')
        .update({ call_happened: true })
        .eq('lead_id', leadId)
        .not('call_date', 'is', null)
        .is('call_happened', null)
        .is('reverted_at', null)
      if (error) console.warn('autoResolveScheduledCallOnSale failed:', error.message)
    } catch (e) {
      console.warn('autoResolveScheduledCallOnSale failed:', e?.message)
    }
  }

  // Ingeplande call geannuleerd (lead heeft afgezegd). call_happened=false zodat
  // 'ie van de due-lijst af is, + outcome_type='cancelled' zodat de no-show-stat
  // 'm NIET meetelt (afzeggen ≠ niet komen opdagen).
  // `reden` is optioneel: waarom de lead afzegde. Hij landt op de call-rij
  // zelf, niet op de verplaatsing erna — daar hoort hij, want het gaat over
  // deze afspraak.
  async cancelScheduledCall(movementId, reden = null) {
    try {
      return await this.schrijfCallUitkomst(movementId,
        {
          call_happened: false,
          outcome_type: 'cancelled',
          ...(reden ? { rejection_reason: reden } : {}),
        }, 'cancelScheduledCall')
    } catch (e) {
      console.error('cancelScheduledCall failed:', e)
      return { success: false, error: e.message }
    }
  }

  // Verplaats een call: sluit de oude af (niet gevoerd) en leg een nieuwe
  // ingeplande call vast in dezelfde sectie met nieuwe datum/tijd.
  async rescheduleScheduledCall(oldMovementId, { leadId, leadName, sectionId, sectionTitle, callDate, callTime, coachId }) {
    try {
      if (oldMovementId) {
        // De oude afspraak krijgt outcome_type='rescheduled'.
        //
        // Alleen call_happened=false zetten was niet genoeg: die oude rij houdt
        // zijn call_date, en "Calls gepland" telt elke call-datum in de periode.
        // Verplaats je een call binnen dezelfde week, dan stonden er ineens twee
        // afspraken in je agenda terwijl het er één is.
        //
        // Aan de rij zelf was dat niet te zien — een verplaatste call en een
        // no-show zien er allebei uit als call_happened=false zonder
        // outcome_type. Vandaar dit eigen label; het onderscheidt "deze afspraak
        // is verhuisd" van "de lead kwam niet opdagen", en die twee horen ook
        // echt verschillend geteld te worden.
        const gemarkeerd = await this.schrijfCallUitkomst(oldMovementId,
          { call_happened: false, outcome_type: 'rescheduled' }, 'rescheduleScheduledCall')
        // Lukt het markeren niet, dan ook geen nieuwe afspraak wegleggen: dan
        // zouden er twee open calls naast elkaar staan en telt hij dubbel.
        if (!gemarkeerd.success) return { success: false, ...gemarkeerd }
      }
      const movementId = await this.logMovement({
        leadId, leadName, fromSectionId: sectionId, fromSectionTitle: sectionTitle,
        toSectionId: sectionId, toSectionTitle: sectionTitle, coachId, callDate, callTime,
      })
      return { success: true, movementId }
    } catch (e) {
      console.error('rescheduleScheduledCall failed:', e)
      return { success: false }
    }
  }

  // ============================================================================
  // STALE LEAD DETECTION SYSTEM
  // ============================================================================

  async checkAndMoveStaleLeads(coachId) {
    try {
      const [sections, leadsWithActivity] = await Promise.all([
        this.getSections(coachId),
        this.getLeadsWithLastActivity(coachId),
      ])
      const staleSections = this.identifyStaleSections(sections)

      const staleSectionCount = Object.keys(staleSections).length
      if (staleSectionCount === 0) {
        return { moved: 0, checked: 0, error: 'No stale sections found' }
      }
      
      // ================================================================
      // v7.1: EXPANDED EXCLUSIONS — snooze + sale + ghost sections
      // ================================================================
      // Alleen de genummerde stil-secties (1/2/3) tellen als "stale" voor de
      // verwerking — NIET de "Follow up stil"-doelsectie (anders zouden leads
      // daar weer uit gehaald worden).
      const staleSectionIds = new Set([staleSections[1], staleSections[2], staleSections[3]].filter(Boolean).map(s => s.id))
      const today = new Date().toISOString().split('T')[0]

      const EXCLUDE_FROM_STALE_PATTERNS = [
        // Snooze / later
        'later follow', 'later opvolg', 'follow up', 'followup', 'snooze', 'parkeer',
        // Sale / converted / client
        'sale', 'verkocht', 'converted', 'klant', 'client', 'gewonnen', 'won',
        // Ghost / lost / unreachable
        'ghost', 'geghost', 'lost', 'verloren', 'afgewezen', 'niet bereikbaar', 'no show'
      ]

      const excludedSectionIds = new Set(
        sections
          .filter(s => EXCLUDE_FROM_STALE_PATTERNS.some(pattern =>
            (s.title || '').toLowerCase().includes(pattern)
          ))
          .map(s => s.id)
      )

      // v8 (issue d93267cf): WHITELIST i.p.v. blacklist. ALLEEN leads uit de
      // actieve gesprek-secties (Gesprek insta / Gesprek Whatsapp) mogen door de
      // stil-automation verplaatst worden. Al het andere (Call voorgesteld,
      // Sales Call, Nieuwe volgers, Sale, No Show, Snooze, ...) blijft met rust —
      // die verplaats je zelf. De stil-secties zelf escaleren apart (staleLeads).
      const ALLOWED_SOURCE_PATTERNS = ['gesprek']
      const allowedSourceIds = new Set(
        sections
          .filter(s => ALLOWED_SOURCE_PATTERNS.some(p => (s.title || '').toLowerCase().includes(p)))
          .map(s => s.id)
      )

      const normalLeads = leadsWithActivity.filter(lead => {
        if (staleSectionIds.has(lead.current_section_id)) return false
        // Alleen gesprek-secties doorschuiven; alle andere kolommen met rust laten.
        if (!allowedSourceIds.has(lead.current_section_id)) return false
        if (lead.contacted_today_date?.split('T')[0] === today) return false
        // Vulde de weekmenu- of split-tool in (tool-koppeling.sql): die man moet
        // een call-voorstel krijgen en blijft in Gesprek insta staan tot je hem
        // zelf verplaatst. Zonder deze regel schuift hij na een dag stilte door
        // naar een stil-kolom en zie je hem niet meer bovenaan.
        if (lead.tool_ingevuld_at) return false
        return true
      })

      const staleLeads = leadsWithActivity.filter(lead =>
        staleSectionIds.has(lead.current_section_id)
      )

      const now = new Date()
      const pendingMoves = []

      // Process NORMAL leads — collect all moves, then run in parallel
      for (const lead of normalLeads) {
        const lastActivity = lead.last_activity ? new Date(lead.last_activity) : null

        let daysSinceActivity
        if (!lastActivity) {
          const created = new Date(lead.created_at)
          daysSinceActivity = Math.floor((now - created) / (1000 * 60 * 60 * 24))
        } else {
          daysSinceActivity = Math.floor((now - lastActivity) / (1000 * 60 * 60 * 24))
        }

        if (daysSinceActivity >= 1) {
          const targetDays = daysSinceActivity >= 3 ? 3 : daysSinceActivity >= 2 ? 2 : 1
          // 3+ dagen stil én al opgevolgd → naar "Follow up stil" i.p.v.
          // "3+ Dagen Stil", zodat de opvolg-werklijst zuiver blijft.
          const targetSection = (targetDays >= 3 && (lead.followup_count || 0) >= 1 && staleSections.followupStil)
            ? staleSections.followupStil
            : staleSections[targetDays]

          if (targetSection && lead.current_section_id !== targetSection.id) {
            pendingMoves.push(this.moveToStaleSection(lead, targetSection, coachId, false))
          }
        }
      }

      // Process STALE leads for escalation — collect all moves, then run in parallel
      for (const lead of staleLeads) {
        const lastActivity = lead.last_activity ? new Date(lead.last_activity) : new Date(lead.created_at)
        const daysSinceActivity = Math.floor((now - lastActivity) / (1000 * 60 * 60 * 24))

        const targetDays = daysSinceActivity >= 3 ? 3 : daysSinceActivity >= 2 ? 2 : 1

        // Al-opgevolgde leads die 3+ dagen stil staan → naar "Follow up stil"
        // (i.p.v. blijven hangen in "3+ Dagen Stil"). Moet vóór de gewone
        // escalatie, anders blokkeert de "zelfde sectie"-check de verplaatsing.
        if (targetDays >= 3 && (lead.followup_count || 0) >= 1 && staleSections.followupStil
            && lead.current_section_id !== staleSections.followupStil.id) {
          pendingMoves.push(this.moveToStaleSection(lead, staleSections.followupStil, coachId, true))
          continue
        }

        const targetSection = staleSections[targetDays]

        if (!targetSection) continue
        if (lead.current_section_id === targetSection.id) continue

        let currentStaleLevel = 0
        for (const [level, section] of Object.entries(staleSections)) {
          if (section.id === lead.current_section_id) {
            currentStaleLevel = parseInt(level)
            break
          }
        }

        if (targetDays > currentStaleLevel) {
          pendingMoves.push(this.moveToStaleSection(lead, targetSection, coachId, true))
        }
      }

      const moveResults = await Promise.all(pendingMoves)
      const movedCount = moveResults.filter(Boolean).length

      return {
        moved: movedCount,
        checked: normalLeads.length + staleLeads.length,
        staleSectionsFound: staleSectionCount
      }
      
    } catch (error) {
      console.error('❌ Check stale leads failed:', error)
      return { moved: 0, checked: 0, error: error.message }
    }
  }

  identifyStaleSections(sections) {
    const staleSections = {}
    
    for (const section of sections) {
      const titleLower = (section.title || '').toLowerCase().trim()

      // "Follow up stil"-sectie: doel voor 3+-dagen-stille leads die al een
      // opvolg-bericht hebben gekregen. EERST checken zodat 'ie niet als gewone
      // stil-sectie wordt gezien.
      if (titleLower.includes('stil') && (titleLower.includes('follow') || titleLower.includes('opvolg'))) {
        staleSections.followupStil = section
        continue
      }

      if (titleLower.includes('1 dag') || titleLower.includes('1d stil') || titleLower === '1 dag stil') {
        staleSections[1] = section
        continue
      }
      if (titleLower.includes('2 dag') || titleLower.includes('2d stil') || titleLower === '2 dagen stil') {
        staleSections[2] = section
        continue
      }
      if (titleLower.includes('3+') || titleLower.includes('3 dag') || titleLower.includes('3d stil') || titleLower === '3+ dagen stil') {
        staleSections[3] = section
        continue
      }
    }
    
    return staleSections
  }

  async getLeadsWithLastActivity(coachId) {
    try {
      // De stale-check kijkt alleen naar activiteit in de afgelopen 1-3 dagen.
      // Movements en notes ouder dan 7 dagen zijn nooit relevant voor stale-detectie;
      // leads zonder recente movement/note vallen terug op last_touched (al in call_leads).
      // Vier queries parallel i.p.v. sequentieel → veel kortere wachttijd.
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

      const [leads, sectionItems, movements, notes] = await Promise.all([
        this._fetchAllRows(() => this.db.supabase
          .from('call_leads')
          .select('id, first_name, last_name, created_at, last_touched, contacted_today_date, followup_count, lead_temperature, tool_ingevuld_at')
          .is('deleted_at', null)),
        this._fetchAllRows(() => this.db.supabase
          .from('lead_section_items')
          .select('lead_id, section_id, previous_section_id, previous_section_title, previous_section_color')),
        this._fetchAllRows(() => this.db.supabase
          .from('lead_movements')
          .select('lead_id, moved_at')
          .gte('moved_at', sevenDaysAgo)
          .order('moved_at', { ascending: false })),
        this._fetchAllRows(() => this.db.supabase
          .from('lead_notes')
          .select('lead_id, created_at')
          .is('deleted_at', null)
          .gte('created_at', sevenDaysAgo)
          .order('created_at', { ascending: false })),
      ])

      const sectionMap = new Map((sectionItems || []).map(item => [item.lead_id, item]))

      const latestMovement = new Map()
      ;(movements || []).forEach(m => {
        if (!latestMovement.has(m.lead_id)) latestMovement.set(m.lead_id, m.moved_at)
      })

      const latestNote = new Map()
      ;(notes || []).forEach(n => {
        if (!latestNote.has(n.lead_id)) latestNote.set(n.lead_id, n.created_at)
      })
      
      return (leads || []).map(lead => {
        const sectionInfo = sectionMap.get(lead.id)
        const moveDate = latestMovement.get(lead.id)
        const noteDate = latestNote.get(lead.id)
        const touchDate = lead.last_touched
        
        const dates = [moveDate, noteDate, touchDate].filter(Boolean).map(d => new Date(d))
        const lastActivity = dates.length > 0 ? new Date(Math.max(...dates)) : null
        
        return {
          ...lead,
          current_section_id: sectionInfo?.section_id || null,
          previous_section_id: sectionInfo?.previous_section_id || null,
          previous_section_title: sectionInfo?.previous_section_title || null,
          previous_section_color: sectionInfo?.previous_section_color || null,
          last_activity: lastActivity?.toISOString() || null,
          last_movement: moveDate || null,
          last_note: noteDate || null
        }
      })
      
    } catch (error) {
      console.error('❌ Get leads with activity failed:', error)
      return []
    }
  }

  // Urgente opvolg-meldingen voor de kanban: leads die HOT zijn óf in een
  // "Call voorgesteld"-sectie staan, en al > `hoursThreshold` uur geen
  // beweging/reactie/opvolging hadden. Vandaag-gecontacteerde en
  // sale/lost/ghost-leads vallen weg. Meest urgent eerst.
  async getUrgentFollowups(coachId, hoursThreshold = 24) {
    try {
      const [leads, sections] = await Promise.all([
        this.getLeadsWithLastActivity(coachId),
        this.getSections(coachId),
      ])
      const titleById = new Map((sections || []).map(s => [s.id, s.title || '']))
      const proposedRe = /voorgesteld|voorstel/i
      const excludeRe = /sale|verkocht|gewonnen|won|klant|client|ghost|geghost|lost|verloren|afgewezen|no show|niet bereikbaar/i
      const today = new Date().toISOString().split('T')[0]
      const now = Date.now()
      const cutoff = hoursThreshold * 3600 * 1000

      const urgent = []
      for (const lead of leads) {
        const sectionTitle = titleById.get(lead.current_section_id) || ''
        if (excludeRe.test(sectionTitle)) continue
        if (lead.contacted_today_date && String(lead.contacted_today_date).split('T')[0] === today) continue

        const isHot = String(lead.lead_temperature || '').toLowerCase() === 'hot'
        const isProposed = proposedRe.test(sectionTitle) || proposedRe.test(lead.previous_section_title || '')
        if (!isHot && !isProposed) continue

        const ref = lead.last_activity ? new Date(lead.last_activity) : new Date(lead.created_at)
        const silentMs = now - ref.getTime()
        if (!(silentMs >= cutoff)) continue

        urgent.push({
          id: lead.id,
          name: `${lead.first_name || ''} ${lead.last_name || ''}`.trim() || 'Naamloze lead',
          sectionId: lead.current_section_id,
          sectionTitle,
          reason: isHot ? 'hot' : 'call',
          hoursSilent: Math.floor(silentMs / 3600000),
        })
      }
      urgent.sort((a, b) => b.hoursSilent - a.hoursSilent)
      return urgent
    } catch (error) {
      console.error('❌ Get urgent followups failed:', error)
      return []
    }
  }

  async moveToStaleSection(lead, targetSection, coachId, isAlreadyStale = false) {
    try {
      const leadName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim() || 'Unknown'

      // Movement insert is fully independent of the reads — fire immediately
      const movInsertPromise = this.db.supabase.from('lead_movements').insert({
        lead_id: lead.id, lead_name: leadName,
        from_section_id: lead.current_section_id,
        from_section_title: isAlreadyStale ? 'Stale Sectie' : (lead.current_section_title || 'Niet toegewezen'),
        to_section_id: targetSection.id, to_section_title: targetSection.title,
        coach_id: coachId, moved_at: new Date().toISOString(), outcome_type: 'auto_stale'
      })

      // Parallel reads: currentSection (conditional) + existingItem
      const [currentSectionResult, existingItemResult] = await Promise.all([
        (!isAlreadyStale && lead.current_section_id)
          ? this.db.supabase.from('lead_sections').select('id, title, color').eq('id', lead.current_section_id).single()
          : Promise.resolve({ data: null }),
        this.db.supabase.from('lead_section_items').select('id, previous_section_id').eq('lead_id', lead.id).limit(1).maybeSingle()
      ])

      const currentSection = currentSectionResult.data
      const existingItem = existingItemResult.data

      let previousSectionData = {}
      if (currentSection) {
        previousSectionData = {
          previous_section_id: currentSection.id,
          previous_section_title: currentSection.title,
          previous_section_color: currentSection.color,
          moved_to_stale_at: new Date().toISOString()
        }
      }

      // VERPLAATSEN, nooit dupliceren: upsert op lead_id (unique constraint).
      // Zo kan één lead nooit in meerdere kolommen tegelijk belanden, ook niet
      // als een vorige run een rare staat achterliet (issue d93267cf, FIX 2).
      const payload = {
        lead_id: lead.id,
        section_id: targetSection.id,
        moved_at: new Date().toISOString(),
        // previous_section alleen zetten bij eerste keer stil worden.
        ...((!isAlreadyStale && !existingItem?.previous_section_id) ? previousSectionData : {}),
        ...(existingItem ? {} : { position: 0 }),
      }
      await Promise.all([
        this.db.supabase.from('lead_section_items').upsert(payload, { onConflict: 'lead_id' }),
        movInsertPromise
      ])

      return true
    } catch (error) {
      console.error('❌ Move to stale section failed:', error)
      return false
    }
  }

  isStaleSectionByTitle(sectionTitle) {
    if (!sectionTitle) return false
    const titleLower = sectionTitle.toLowerCase().trim()
    return (
      titleLower.includes('1 dag') || titleLower.includes('2 dag') ||
      titleLower.includes('3 dag') || titleLower.includes('3+') ||
      titleLower.includes('stil') || titleLower.includes('stale') || titleLower.includes('inactive')
    )
  }

  // Specifiek de "Follow up stil"-sectie (subset van isStaleSectionByTitle).
  // Hier hoort een binnenkomende reactie de opvolg-teller naar 0 te resetten.
  isFollowupStilSectionTitle(sectionTitle) {
    if (!sectionTitle) return false
    const t = sectionTitle.toLowerCase()
    return ['follow up stil', 'followup stil', 'opvolg stil', 'opgevolgd stil'].some(p => t.includes(p))
  }

  async clearPreviousSectionData(leadId) {
    try {
      await this.db.supabase.from('lead_section_items').update({
        previous_section_id: null, previous_section_title: null,
        previous_section_color: null, moved_to_stale_at: null
      }).eq('lead_id', leadId)
      return true
    } catch (error) {
      console.error('❌ Clear previous section data failed:', error)
      return false
    }
  }

  async getPreviousSectionInfo(leadId) {
    try {
      const { data } = await this.db.supabase
        .from('lead_section_items')
        .select('previous_section_id, previous_section_title, previous_section_color, moved_to_stale_at')
        .eq('lead_id', leadId)
        .maybeSingle()
      
      if (data?.previous_section_id) {
        return { id: data.previous_section_id, title: data.previous_section_title, color: data.previous_section_color, movedAt: data.moved_to_stale_at }
      }
      return null
    } catch (error) {
      console.error('❌ Get previous section info failed:', error)
      return null
    }
  }

  // ============================================================================
  // ACTIVITY ANALYTICS
  // ============================================================================

  async getTodayActivity(coachId) {
    try {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const todayISO = today.toISOString()

      const [
        { data: movements, error: movError },
        { data: touchedLeads, error: touchError },
      ] = await Promise.all([
        this.db.supabase
          .from('lead_movements')
          .select('*')
          .gte('moved_at', todayISO)
          .order('moved_at', { ascending: false }),
        this.db.supabase
          .from('call_leads')
          .select('id, first_name, last_name, created_at, last_touched, lead_source')
          .gte('last_touched', todayISO)
          .is('deleted_at', null),
      ])

      if (movError) throw movError
      if (touchError) throw touchError

      const movementsBySection = {}
      const movementsList = []

      ;(movements || []).forEach(mov => {
        const toSection = mov.to_section_title || 'Unknown'
        const fromSection = mov.from_section_title || 'Niet toegewezen'

        if (!movementsBySection[toSection]) {
          movementsBySection[toSection] = { count: 0, leads: [] }
        }
        movementsBySection[toSection].count++
        movementsBySection[toSection].leads.push(mov.lead_id)

        movementsList.push({
          leadName: mov.lead_name || 'Unknown',
          leadId: mov.lead_id,
          from: fromSection, to: toSection,
          time: new Date(mov.moved_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
        })
      })

      const newOutreach = (touchedLeads || []).filter(lead => {
        const created = new Date(lead.created_at)
        created.setHours(0, 0, 0, 0)
        return created.getTime() === today.getTime()
      })

      const followUps = (touchedLeads || []).filter(lead => {
        const created = new Date(lead.created_at)
        created.setHours(0, 0, 0, 0)
        return created.getTime() < today.getTime()
      })

      return {
        movements: movements || [],
        movementsBySection,
        totalMovements: movements?.length || 0,
        newOutreach: newOutreach.length,
        followUps: followUps.length,
        totalTouches: newOutreach.length + followUps.length,
        touchedLeadIds: (touchedLeads || []).map(l => l.id),
        movementsList,
        newOutreachLeads: newOutreach.map(l => ({
          name: `${l.first_name || ''} ${l.last_name || ''}`.trim() || 'Unknown',
          source: l.lead_source || 'manual',
          time: new Date(l.created_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
        })),
        followUpLeads: followUps.map(l => ({
          name: `${l.first_name || ''} ${l.last_name || ''}`.trim() || 'Unknown',
          source: l.lead_source || 'manual'
        }))
      }
    } catch (error) {
      console.error('❌ Get today activity failed:', error)
      return {
        movements: [], movementsBySection: {}, totalMovements: 0,
        newOutreach: 0, followUps: 0, totalTouches: 0, touchedLeadIds: [],
        movementsList: [], newOutreachLeads: [], followUpLeads: []
      }
    }
  }

  async getTodayFunnelStats(coachId) {
    try {
      const today = new Date()
      today.setHours(0, 0, 0, 0)

      const movements = await this._fetchMovementsPaged(today.toISOString(), null, '*')

      const NO_SHOW_KEYWORDS = ['no show', 'no-show', 'noshow']
      const funnelKeywords = {
        replied: ['replied', 'gereageerd', 'reactie', 'response', 'antwoord'],
        conversation: ['gesprek', 'conversation', 'kwalificatie', 'qualified', 'interesse'],
        callScheduled: ['call', 'meeting', 'afspraak', 'ingepland', 'scheduled', 'booking']
      }

      const funnel = {
        replied: { count: 0, leads: [] },
        conversation: { count: 0, leads: [] },
        callScheduled: { count: 0, leads: [] },
        noShow: { count: 0, leads: [] },
      }

      ;(movements || []).forEach(mov => {
        const toSection = (mov.to_section_title || '').toLowerCase()
        const leadInfo = {
          name: mov.lead_name || 'Unknown',
          from: mov.from_section_title || 'Unknown',
          time: new Date(mov.moved_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
        }
        // Count no-shows BEFORE the negative-words filter — same reason as
        // the range version.
        if (NO_SHOW_KEYWORDS.some(kw => toSection.includes(kw))) {
          funnel.noShow.count++
          funnel.noShow.leads.push(leadInfo)
          return
        }
        if (NEGATIVE_FUNNEL_WORDS.some(w => toSection.includes(w))) return
        for (const [stage, keywords] of Object.entries(funnelKeywords)) {
          if (keywords.some(kw => toSection.includes(kw))) {
            funnel[stage].count++
            funnel[stage].leads.push(leadInfo)
            break
          }
        }
      })

      return funnel
    } catch (error) {
      console.error('❌ Get funnel stats failed:', error)
      return { replied: { count: 0, leads: [] }, conversation: { count: 0, leads: [] }, callScheduled: { count: 0, leads: [] }, noShow: { count: 0, leads: [] } }
    }
  }

  // All call-proposal messages logged in [startISO, endISO). Joins each
  // message back to its lead's CURRENT section so the stats UI can show
  // outcome: did this proposal land in "Sales Call" / "Klant" (worked)
  // or is the lead still sitting in "Call voorgesteld" / a stale section
  // (didn't convert)?
  async getRangeCallProposals(coachId, startISO, endISO) {
    try {
      const { data: msgs, error } = await this.db.supabase
        .from('lead_notes')
        .select('id, lead_id, content, created_at')
        .eq('coach_id', coachId)
        .eq('note_type', 'call_proposal')
        .is('deleted_at', null)
        .gte('created_at', startISO)
        .lt('created_at', endISO)
        .order('created_at', { ascending: false })
        .limit(50)
      if (error) throw error
      if (!msgs?.length) return []
      const leadIds = [...new Set(msgs.map(m => m.lead_id))]
      // Load lead names + their current section (via lead_section_items
      // joined to lead_sections). Used purely for display + outcome.
      const [{ data: leads }, { data: items }] = await Promise.all([
        this.db.supabase.from('call_leads')
          .select('id, first_name, last_name')
          .in('id', leadIds),
        this.db.supabase.from('lead_section_items')
          .select('lead_id, lead_sections:section_id(id, title, color)')
          .in('lead_id', leadIds),
      ])
      const leadMap = new Map((leads || []).map(l => [l.id, l]))
      const sectionMap = new Map(
        (items || []).map(i => [i.lead_id, i.lead_sections || null])
      )
      // Classify the outcome based on the lead's current section title.
      const classify = (sec) => {
        if (!sec) return { key: 'open', label: 'Open', color: '#6b7280' }
        const t = (sec.title || '').toLowerCase()
        if (NEGATIVE_FUNNEL_WORDS.some(w => t.includes(w))) {
          return { key: 'lost', label: 'Verloren', color: '#ef4444' }
        }
        if (t.includes('sale') || t.includes('verkocht') || t.includes('klant') || t.includes('client') || t.includes('won') || t.includes('gewonnen')) {
          return { key: 'sale', label: 'Sale', color: '#10b981' }
        }
        if (t.includes('sales call') || t.includes('ingepland') || t.includes('scheduled') || t.includes('booking') || t.includes('afspraak') || t.includes('meeting')) {
          return { key: 'scheduled', label: 'Call ingepland', color: '#FFD700' }
        }
        if (t.includes('voorgesteld') || t.includes('voorstel')) {
          return { key: 'proposed', label: 'Nog open', color: '#f59e0b' }
        }
        return { key: 'other', label: sec.title || 'Onbekend', color: sec.color || '#6b7280' }
      }
      return msgs.map(m => {
        const lead = leadMap.get(m.lead_id)
        const section = sectionMap.get(m.lead_id)
        return {
          id: m.id,
          lead_id: m.lead_id,
          lead_name: lead
            ? `${lead.first_name || ''} ${lead.last_name || ''}`.trim() || 'Onbekend'
            : 'Onbekend',
          content: m.content,
          created_at: m.created_at,
          outcome: classify(section),
        }
      })
    } catch (e) {
      console.error('❌ Get call proposals failed:', e)
      return []
    }
  }

  // Daily time-series for the growth chart. Returns one row per day in
  // [startISO, endISO) with: nieuwe leads created that day + a per-stage
  // bucket of movement-counts (replied / callProposed / callScheduled /
  // sale) + follow-ups sent that day.
  //
  // Negative-outcome sections (Sale verloren, Ghost, …) are excluded via
  // the same NEGATIVE_FUNNEL_WORDS guard used elsewhere so the chart
  // doesn't double-count a lost lead as a "sale".
  async getDailyTimeSeries(coachId, startISO, endISO) {
    try {
      // Pull the underlying rows once, then bucket client-side per local
      // calendar day. Avoids N queries (one per day) and lets us re-use
      // the existing funnel-keyword logic.
      const [{ data: leads }, movements, { data: followupLeads }] = await Promise.all([
        this.db.supabase.from('call_leads')
          .select('id, created_at')
          .eq('coach_id', coachId)
          .gte('created_at', startISO).lt('created_at', endISO)
          .is('deleted_at', null),
        // gepagineerd → niet afgekapt op 1000 rijen bij veel movements
        this._fetchMovementsPaged(startISO, endISO, 'moved_at, to_section_title'),
        this.db.supabase.from('call_leads')
          .select('last_followup_sent_at')
          .eq('coach_id', coachId)
          .gte('last_followup_sent_at', startISO).lt('last_followup_sent_at', endISO),
      ])

      const NO_SHOW_KEYWORDS = ['no show', 'no-show', 'noshow']
      const stages = {
        replied:       ['replied', 'gereageerd', 'reactie', 'response', 'antwoord'],
        callProposed:  ['voorgesteld', 'voorstel'],
        callScheduled: ['sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting'],
        sale:          ['sale', 'verkocht', 'klant', 'client', 'gewonnen', 'won', 'deal'],
      }

      // Build empty buckets for every day in the window so the chart has
      // continuous X-axis even when a day has zero activity.
      const startDay = new Date(startISO); startDay.setHours(0,0,0,0)
      // Vergelijk met de ECHTE eind-tijd (niet afgerond op middernacht), anders
      // valt de huidige/laatste dag weg — bv. bij "Vandaag" (end = nu) zou de lus
      // 0 keer draaien. Zo krijgt de dag van `endISO` altijd een emmer.
      const endTs = new Date(endISO)
      const buckets = {}
      for (let d = new Date(startDay); d < endTs; d.setDate(d.getDate() + 1)) {
        const key = lokaleDag(d)
        buckets[key] = {
          date: key,
          newLeads: 0, followups: 0,
          replied: 0, callProposed: 0, callScheduled: 0, sale: 0,
          noShow: 0,
        }
      }
      const dayKey = (iso) => lokaleDag(iso)

      ;(leads || []).forEach(l => {
        const k = dayKey(l.created_at)
        if (buckets[k]) buckets[k].newLeads += 1
      })
      ;(followupLeads || []).forEach(f => {
        if (!f.last_followup_sent_at) return
        const k = dayKey(f.last_followup_sent_at)
        if (buckets[k]) buckets[k].followups += 1
      })
      ;(movements || []).forEach(m => {
        const t = (m.to_section_title || '').toLowerCase()
        const k = dayKey(m.moved_at)
        if (!buckets[k]) return
        if (NO_SHOW_KEYWORDS.some(kw => t.includes(kw))) {
          buckets[k].noShow += 1
          return
        }
        if (NEGATIVE_FUNNEL_WORDS.some(w => t.includes(w))) return
        for (const [stage, kws] of Object.entries(stages)) {
          if (kws.some(kw => t.includes(kw))) {
            buckets[k][stage] += 1
            break
          }
        }
      })

      return Object.values(buckets).sort((a, b) => a.date.localeCompare(b.date))
    } catch (e) {
      console.error('❌ Get daily time series failed:', e)
      return []
    }
  }

  // Reaction stats for a date range. Uses the two card-counters as the
  // source of truth (NOT funnel-section keywords) because the user
  // explicitly toggles these per lead — they're the authoritative signal:
  //   reply_count    > 0  → lead reacted to outreach
  //   followup_count > 0  → coach had to chase (= no reply yet)
  // Window applies to lead.created_at — counts the cohort created in this
  // window, regardless of when the reply/follow-up happened later.
  // Gemiddeld aantal opvolg-berichten voor leads die in de periode een
  // call kregen voorgesteld (call_proposed of call_scheduled). Geeft de
  // coach inzicht in messaging-efficiency: hoeveel berichten kost het je
  // gemiddeld om bij een call-voorstel te komen?
  async getRangeAvgFollowupsBeforeCall(coachId, startISO, endISO) {
    try {
      const CALL_KEYWORDS = ['voorgesteld', 'voorstel', 'sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting']
      const NEG = NEGATIVE_FUNNEL_WORDS
      const { data: moves, error } = await this.db.supabase
        .from('lead_movements')
        .select('lead_id, to_section_title, moved_at')
        .gte('moved_at', startISO)
        .lt('moved_at', endISO)
      if (error) throw error

      const callLeadIds = new Set()
      ;(moves || []).forEach(m => {
        const t = (m.to_section_title || '').toLowerCase()
        if (NEG.some(w => t.includes(w))) return
        if (CALL_KEYWORDS.some(k => t.includes(k))) callLeadIds.add(m.lead_id)
      })
      if (callLeadIds.size === 0) return { count: 0, avgFollowups: null }

      const { data: leads, error: leadErr } = await this.db.supabase
        .from('call_leads')
        .select('id, followup_count')
        .in('id', Array.from(callLeadIds))
        .eq('coach_id', coachId)
        .is('deleted_at', null)
      if (leadErr) throw leadErr

      const counts = (leads || []).map(l => Number(l.followup_count) || 0)
      if (counts.length === 0) return { count: 0, avgFollowups: null }
      const avg = counts.reduce((s, n) => s + n, 0) / counts.length
      return { count: counts.length, avgFollowups: Math.round(avg * 10) / 10 }
    } catch (e) {
      console.error('❌ getRangeAvgFollowupsBeforeCall failed:', e)
      return { count: 0, avgFollowups: null }
    }
  }

  async getRangeReactionStats(coachId, startISO, endISO) {
    try {
      // GEEN coach_id-filter: net als getRangeFunnelStats leunen we op RLS, zodat
      // ook de team-leads (toegevoegd door een andere coach in het team) meetellen.
      // Voorheen zag je 0 nieuwe leads als een teamgenoot ze had aangemaakt.
      //
      // COUNT-only queries i.p.v. rijen ophalen: een gewone .select() capt op
      // PostgREST's 1000-rijen-default, waardoor "Nieuwe leads" bij >1000 leads
      // in de periode bleef hangen op 1000. head:true + count:'exact' telt op de
      // server en kent die cap niet.
      const base = () => this.db.supabase
        .from('call_leads')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', startISO)
        .lt('created_at', endISO)
        .is('deleted_at', null)

      const [
        { count: newCount, error: newErr },
        // "Reacted" = de lead heeft een first_reply_at stamp (ooit van 0→1
        // geklikt). Latere +'s op andere dagen bumpen reply_count maar
        // her-markeren deze metric niet — anders verwar je response-rate met
        // conversation-engagement.
        { count: reactedCount },
        { count: followedCount },
      ] = await Promise.all([
        base(),
        base().not('first_reply_at', 'is', null),
        base().gt('followup_count', 0),
      ])
      if (newErr) throw newErr
      const newLeads       = newCount     || 0
      const reactedLeads   = reactedCount || 0
      const followedLeads  = followedCount || 0
      const notReactedYet  = newLeads - reactedLeads
      // Follow-ups SENT in the window, reacties IN het venster (first_reply_at),
      // en losse reactie-events — alle drie parallel ophalen.
      const [
        { count: followupsInWindow },
        { count: reactionsInWindow },
        rxResult,
      ] = await Promise.all([
        this.db.supabase
          .from('call_leads')
          .select('id', { count: 'exact', head: true })
          .gte('last_followup_sent_at', startISO)
          .lt('last_followup_sent_at', endISO)
          .is('deleted_at', null),
        this.db.supabase
          .from('call_leads')
          .select('id', { count: 'exact', head: true })
          .gte('first_reply_at', startISO)
          .lt('first_reply_at', endISO)
          .is('deleted_at', null),
        // Let op: een Supabase query-builder is een thenable, geen Promise —
        // hij heeft wél .then() maar GEEN .catch(). Die er direct op aanroepen
        // gooit "b.catch is not a function" nog vóór de query vertrekt, en die
        // fout sloopt de hele Promise.all. Vandaar .then(…, …) met een tweede
        // argument: dat vangt de afwijzing zonder .catch nodig te hebben.
        this.db.supabase
          .from('lead_reaction_events')
          .select('delta')
          .gte('created_at', startISO)
          .lt('created_at', endISO)
          .then(
            (res) => res,
            (e) => { console.warn('reaction events read failed:', e?.message); return { data: [] } },
          ),
      ])
      let reactionEventsInWindow = ((rxResult?.data) || []).reduce((s, e) => s + (Number(e.delta) || 0), 0)
      if (reactionEventsInWindow < 0) reactionEventsInWindow = 0
      return {
        newLeads,
        reactedLeads, notReactedYet, followedLeads,
        followupsInWindow: followupsInWindow || 0,
        reactionsInWindow: reactionsInWindow || 0,
        reactionEventsInWindow,
      }
    } catch (e) {
      console.error('❌ Get range reaction stats failed:', e)
      return { newLeads: 0, reactedLeads: 0, notReactedYet: 0, followedLeads: 0, followupsInWindow: 0, reactionsInWindow: 0, reactionEventsInWindow: 0 }
    }
  }

  // Count of leads where the most recent follow-up was sent today (date,
  // local time). Uses the denormalized `last_followup_sent_at` stamp the
  // KanbanCard writes on every + click. One lead = one entry per day (option 1
  // tradeoff — 2 follow-ups to same lead in 1 day still counts as 1).
  async getTodayFollowupCount(coachId) {
    try {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const { count, error } = await this.db.supabase
        .from('call_leads')
        .select('id', { count: 'exact', head: true })
        .eq('coach_id', coachId)
        .gte('last_followup_sent_at', today.toISOString())
      if (error) throw error
      return count || 0
    } catch (error) {
      console.error('❌ Get today followup count failed:', error)
      return 0
    }
  }

  // Range version of getTodayActivity — same payload shape but for any
  // [start, end) window. `startISO` is the inclusive lower bound, `endISO`
  // the exclusive upper bound (both ISO strings, e.g. midnight boundaries).
  async getRangeActivity(coachId, startISO, endISO) {
    try {
      const [
        { data: movements, error: movError },
        { data: touchedLeads, error: touchError },
      ] = await Promise.all([
        this.db.supabase
          .from('lead_movements')
          .select('*')
          .gte('moved_at', startISO)
          .lt('moved_at', endISO)
          .order('moved_at', { ascending: false }),
        this.db.supabase
          .from('call_leads')
          .select('id, first_name, last_name, created_at, last_touched, lead_source')
          .gte('last_touched', startISO)
          .lt('last_touched', endISO)
          .is('deleted_at', null),
      ])
      if (movError) throw movError
      if (touchError) throw touchError

      const movementsBySection = {}
      const movementsList = []
      ;(movements || []).forEach(mov => {
        const toSection = mov.to_section_title || 'Unknown'
        const fromSection = mov.from_section_title || 'Niet toegewezen'
        if (!movementsBySection[toSection]) movementsBySection[toSection] = { count: 0, leads: [] }
        movementsBySection[toSection].count++
        movementsBySection[toSection].leads.push(mov.lead_id)
        movementsList.push({
          leadName: mov.lead_name || 'Unknown',
          leadId: mov.lead_id,
          from: fromSection, to: toSection,
          time: new Date(mov.moved_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        })
      })

      // Touches: any lead whose last_touched falls in this window. New
      // outreach = those whose created_at also falls inside; otherwise it's
      // a follow-up of an older lead.

      const startT = new Date(startISO).getTime()
      const endT = new Date(endISO).getTime()
      const newOutreach = (touchedLeads || []).filter(l => {
        const t = new Date(l.created_at).getTime()
        return t >= startT && t < endT
      })
      const followUps = (touchedLeads || []).filter(l => {
        const t = new Date(l.created_at).getTime()
        return t < startT
      })

      return {
        movements: movements || [],
        movementsBySection,
        totalMovements: movements?.length || 0,
        newOutreach: newOutreach.length,
        followUps: followUps.length,
        totalTouches: newOutreach.length + followUps.length,
        touchedLeadIds: (touchedLeads || []).map(l => l.id),
        movementsList,
      }
    } catch (error) {
      console.error('❌ Get range activity failed:', error)
      return {
        movements: [], movementsBySection: {}, totalMovements: 0,
        newOutreach: 0, followUps: 0, totalTouches: 0,
        touchedLeadIds: [], movementsList: [],
      }
    }
  }

  // Range version of getTodayFunnelStats.
  // Haalt ALLE movements in een window op, gepagineerd. Zonder dit kapt Supabase
  // op 1000 rijen (de nieuwste); bij veel stil-automation-verkeer (2000+/week)
  // vielen de echte funnel-movements erbuiten -> stats toonden maar ~3. (bugfix)
  async _fetchMovementsPaged(startISO, endISO = null, columns = '*') {
    const pageSize = 1000
    const rows = []
    for (let from = 0; ; from += pageSize) {
      let q = this.db.supabase
        .from('lead_movements')
        .select(columns)
        .gte('moved_at', startISO)
        .is('reverted_at', null)
        .order('moved_at', { ascending: false })
        .range(from, from + pageSize - 1)
      if (endISO) q = q.lt('moved_at', endISO)
      const { data, error } = await q
      if (error) throw error
      if (data && data.length) rows.push(...data)
      if (!data || data.length < pageSize) break
    }
    return rows
  }

  async getRangeFunnelStats(coachId, startISO, endISO) {
    try {
      // Datum-buckets (call gevoerd / no-show / calls geboekt) vergelijken op
      // call_date, een KALENDERDATUM. De ISO-string is UTC, dus .split('T')[0]
      // geeft voor een coach ten oosten van UTC de VORIGE dag (lokaal middernacht
      // = 22:00 UTC de dag ervoor) → "vandaag" pakte dan gisteren mee. Daarom
      // de LOKALE kalenderdatum van het moment gebruiken.
      const localDateStr = (iso) => {
        if (!iso) return ''
        const d = new Date(iso)
        if (isNaN(d.getTime())) return String(iso).split('T')[0]
        const p = (n) => String(n).padStart(2, '0')
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
      }
      // LAATSTE kalenderdag van de periode. Alle callers geven een EXCLUSIEVE
      // eind-grens door (maandag+7, dag+1, 1e van de volgende maand) — die
      // rechtstreeks door localDateStr halen gaf de maandag ná de week, waardoor
      // calls op die maandag nog in de vorige week meetelden (week 34 toonde 7
      // i.p.v. 5: de twee calls van 24 aug lekten erin). Eén milliseconde eraf
      // geeft de laatste dag die écht in de periode zit, en werkt ook voor de
      // callers die een inclusief eind meesturen (…T23:59:59 of "nu").
      const lastDateStr = (iso) => {
        if (!iso) return ''
        const t = Date.parse(iso)
        if (isNaN(t)) return localDateStr(iso)
        return localDateStr(new Date(t - 1))
      }
      // Nieuwste eerst → drill-down leest chronologisch; gepagineerd zodat de
      // 1000-rijen-cap de tellingen niet meer afknijpt.
      const movements = await this._fetchMovementsPaged(startISO, endISO, '*')
      // ORDER MATTERS — first match wins. We check `callProposed` ahead of
      // `callScheduled` so a section titled "Call voorgesteld" lands in the
      // proposed-bucket and "Sales Call" / "Ingepland" lands in the
      // scheduled-bucket. Generic 'call' is intentionally NOT in the
      // scheduled keywords because that would catch "Call voorgesteld" too.
      // `noShow` is tracked separately and checked BEFORE the negative-words
      // skip so we can count no-shows even though "no show" is in the
      // NEGATIVE_FUNNEL_WORDS exclusion list (used to keep them out of the
      // positive stages like `sale` / `callScheduled`).
      // Call afgewezen — negatief eindpunt op de call-fase. Apart geteld (met een
      // reden-breakdown), net als no-show.
      const REJECTED_KEYWORDS = ['afgewezen', 'geweigerd', 'call afgewezen', 'rejected']
      // Sale verloren — negatief eindpunt ná de call (objectie-breakdown). Apart
      // geteld, en VÓÓR de NEGATIVE_FUNNEL_WORDS-skip (die 'verloren'/'lost' bevat).
      const SALE_LOST_KEYWORDS = ['verloren', 'lost']
      // Niet geschikt — lead die geen goede fit is (coach diskwalificeert). Eigen
      // eindpunt + stat, apart geteld op moved_at.
      const NOT_SUITABLE_KEYWORDS = ['niet geschikt', 'ongeschikt', 'niet passend']
      const funnelKeywords = {
        replied:       ['replied', 'gereageerd', 'reactie', 'response', 'antwoord'],
        conversation:  ['gesprek', 'conversation', 'kwalificatie', 'qualified', 'interesse'],
        callProposed:  ['voorgesteld', 'voorstel'],
        callScheduled: ['sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting'],
        sale:          ['sale', 'verkocht', 'klant', 'client', 'gewonnen', 'won', 'deal'],
      }
      const funnel = {
        replied:       { count: 0, leads: [] },
        conversation:  { count: 0, leads: [] },
        callProposed:  { count: 0, leads: [] },
        callScheduled: { count: 0, happenedCount: 0, leads: [] },
        callBooked:    { count: 0, leads: [] },
        callHeld:      { count: 0, leads: [] },
        sale:          { count: 0, leads: [], omzet: 0, toegezegd: 0, posten: [] },
        noShow:        { count: 0, leads: [] },
        callRejected:  { count: 0, leads: [], reasons: {} },
        saleLost:      { count: 0, leads: [], reasons: {} },
        notSuitable:   { count: 0, leads: [] },
      }
      // Funnel-rang van een sectietitel (zelfde first-match-volgorde als de
      // funnelKeywords hieronder). Gebruikt om TERUGWAARTSE verplaatsingen niet
      // als een nieuwe funnel-stap te tellen: een lead die van 'Sales Call'
      // terug naar 'Call voorgesteld' wordt gesleept is géén nieuw voorstel.
      // 0 = pre-funnel/neutraal (insta, gesprek, stil, no-show, niet toegewezen).
      const stageRank = { replied: 1, conversation: 2, callProposed: 3, callScheduled: 4, sale: 5 }
      const rankOf = (title) => {
        const t = (title || '').toLowerCase()
        for (const [stage, keywords] of Object.entries(funnelKeywords)) {
          if (keywords.some(kw => t.includes(kw))) return stageRank[stage] || 0
        }
        return 0
      }
      // Per stap tellen we elke lead maximaal één keer binnen de periode, zodat
      // heen-en-weer geschuif of dubbele movements de teller niet opblazen.
      const seen = {
        replied: new Set(), conversation: new Set(), callProposed: new Set(),
        callScheduled: new Set(), sale: new Set(), callRejected: new Set(),
        saleLost: new Set(), notSuitable: new Set(),
      }

      // "Door wie" — resolve coach_id → naam voor de drill-down per stat. De
      // ingelogde coach (coachId) wordt "Jij", teamleden krijgen hun
      // profiles.full_name (bv. "Coach Horstink"). Best-effort: faalt dit, dan
      // valt het terug op een neutraal label.
      const coachIds = [...new Set((movements || []).map(m => m.coach_id).filter(Boolean))]
      const coachNameMap = {}
      if (coachIds.length) {
        try {
          const { data: profs } = await this.db.supabase
            .from('profiles').select('id, full_name').in('id', coachIds)
          ;(profs || []).forEach(p => { if (p.full_name) coachNameMap[p.id] = p.full_name })
        } catch (e) { console.warn('coach name lookup failed:', e?.message) }
      }
      const coachLabel = (cid) => {
        if (!cid) return 'Onbekend'
        if (coachId && cid === coachId) return 'Jij'
        return coachNameMap[cid] || 'Teamlid'
      }

      ;(movements || []).forEach(mov => {
        const toSection = (mov.to_section_title || '').toLowerCase()
        const fromRank = rankOf(mov.from_section_title)
        const leadId = mov.lead_id
        // Uitgestelde sale (start/betaling onzeker): telt nergens mee — geen
        // sale, geen omzet, geen toegezegd. Opvolgen gaat via Business OS.
        if (mov.challenge_status === 'uitgesteld') return
        // Omzet: elke movement met een ingevulde order-waarde telt mee (die
        // wordt alleen bij een sale gezet). Vóór de early-returns zodat 'ie
        // altijd meetelt, ook als de sectie geen puur "Sale"-label heeft.
        //
        // Maar pas als het geld binnen is. Een lead die ja zegt terwijl je nog
        // op de betaling wacht (payment_received = false) telt wél als sale —
        // dat is je ja-teller — maar nog niet als omzet, anders staat er geld
        // op je scherm dat niet op je rekening staat. Een reservering is de
        // uitzondering: daar is een deel binnen en telt het hele bedrag mee,
        // precies zoals het altijd al werkte.
        const geldBinnen = mov.payment_received === true || mov.is_reservation === true
        if (mov.order_value != null && geldBinnen) funnel.sale.omzet += Number(mov.order_value) || 0
        // Wat je wél verkocht maar nog niet ontving: de ja's die op betaling
        // wachten. Apart geteld, zodat je ziet wat er nog op te halen valt.
        if (mov.order_value != null && !geldBinnen) funnel.sale.toegezegd += Number(mov.order_value) || 0
        // De losse sales achter Orderwaarde en Toegezegd, voor het uitlegvenster.
        if (mov.order_value != null && funnel.sale.posten) {
          funnel.sale.posten.push({ naam: mov.lead_name || 'Onbekend', bedrag: Number(mov.order_value) || 0, datum: mov.moved_at, binnen: geldBinnen })
        }
        const leadInfo = {
          id: mov.id,  // movement-id → nodig om deze stat-regel terug te kunnen draaien
          leadId: mov.lead_id,
          name: mov.lead_name || 'Unknown',
          from: (mov.from_section_title || 'Unknown').trim(),
          to: (mov.to_section_title || '—').trim(),
          time: new Date(mov.moved_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          at: mov.moved_at,
          by: coachLabel(mov.coach_id),
        }
        // No-show wordt NIET meer hier (op moved_at) geteld, maar verderop op
        // call_date — zie het noShow-blok na de loop. No-Show-secties vallen door
        // naar de NEGATIVE_FUNNEL_WORDS-skip zodat ze niet in positieve stappen
        // belanden.
        if (REJECTED_KEYWORDS.some(kw => toSection.includes(kw))) {
          if (leadId && seen.callRejected.has(leadId)) return
          if (leadId) seen.callRejected.add(leadId)
          const reason = (mov.rejection_reason || '').trim() || 'Onbekend'
          funnel.callRejected.reasons[reason] = (funnel.callRejected.reasons[reason] || 0) + 1
          funnel.callRejected.count++
          funnel.callRejected.leads.push({ ...leadInfo, reason })
          return
        }
        if (SALE_LOST_KEYWORDS.some(kw => toSection.includes(kw))) {
          if (leadId && seen.saleLost.has(leadId)) return
          if (leadId) seen.saleLost.add(leadId)
          const reason = (mov.rejection_reason || '').trim() || 'Onbekend'
          funnel.saleLost.reasons[reason] = (funnel.saleLost.reasons[reason] || 0) + 1
          funnel.saleLost.count++
          funnel.saleLost.leads.push({ ...leadInfo, reason })
          return
        }
        if (NOT_SUITABLE_KEYWORDS.some(kw => toSection.includes(kw))) {
          if (leadId && seen.notSuitable.has(leadId)) return
          if (leadId) seen.notSuitable.add(leadId)
          funnel.notSuitable.count++
          funnel.notSuitable.leads.push(leadInfo)
          return
        }
        if (NEGATIVE_FUNNEL_WORDS.some(w => toSection.includes(w))) return
        for (const [stage, keywords] of Object.entries(funnelKeywords)) {
          if (keywords.some(kw => toSection.includes(kw))) {
            const toRank = stageRank[stage] || 0
            // Terugwaartse/laterale verplaatsing vanaf een gelijke of latere
            // stap → geen nieuwe funnel-stap, niet tellen.
            if (fromRank >= toRank) break
            // Unieke lead per stap.
            if (leadId && seen[stage].has(leadId)) break
            if (leadId) seen[stage].add(leadId)
            funnel[stage].count++
            funnel[stage].leads.push(leadInfo)
            if (stage === 'callScheduled') {
              const todayStr = new Date().toISOString().split('T')[0]
              if (!mov.call_date || mov.call_date <= todayStr) {
                funnel.callScheduled.happenedCount++
              }
            }
            break
          }
        }
      })

      // Call gevoerd — ingeplande calls die als "gevoerd" (Sale/Sale verloren)
      // zijn afgehandeld, geteld op de CALL-datum (niet moved_at) binnen de periode.
      try {
        const startDate = localDateStr(startISO)
        const endDate = lastDateStr(endISO)
        if (startDate && endDate) {
          const { data: heldRows } = await this.db.supabase
            .from('lead_movements')
            .select('id, lead_id, lead_name, call_date, from_section_title, to_section_title')
            .eq('call_happened', true)
            .is('reverted_at', null)
            .gte('call_date', startDate).lte('call_date', endDate)
          const heldSeen = new Set()
          ;(heldRows || []).forEach(r => {
            if (r.lead_id && !heldSeen.has(r.lead_id)) {
              heldSeen.add(r.lead_id)
              funnel.callHeld.count++
              funnel.callHeld.leads.push({ id: r.id, leadId: r.lead_id, name: r.lead_name || 'Unknown', at: r.call_date, from: r.from_section_title || null, to: r.to_section_title || null })
            }
          })
        }
      } catch (e) { console.warn('callHeld count failed:', e?.message) }

      // No-show — ingeplande calls die niet-gevoerd waren, geteld op de CALL-datum
      // (net als callHeld), NIET op moved_at. Zo vervuilt het opruimen van oude
      // no-show-kaarten op het bord de week-stats niet meer. Per lead kijken we naar
      // de LAATSTE ingeplande call: een verplaatsing (reschedule) zet de oude call op
      // call_happened=false maar legt een nieuwe call vast — alleen als de láátste
      // ingeplande call niet-gevoerd is, telt de lead als no-show.
      try {
        const startDate = localDateStr(startISO)
        const endDate = lastDateStr(endISO)
        if (startDate && endDate) {
          // Gepagineerd: zonder .range() knijpt PostgREST dit op 1000 rijen af en
          // verdwijnen ingeplande calls stilletjes uit de telling zodra de
          // call-historie voorbij dat aantal groeit.
          const schedRows = []
          for (let from = 0; ; from += 1000) {
            const { data, error } = await this.db.supabase
              .from('lead_movements')
              .select('id, lead_id, lead_name, call_date, call_happened, moved_at, outcome_type, from_section_title, to_section_title')
              .not('call_date', 'is', null)
              .is('reverted_at', null)
              .order('call_date', { ascending: false })
              .range(from, from + 999)
            if (error) throw error
            if (data && data.length) schedRows.push(...data)
            if (!data || data.length < 1000) break
          }

          // Calls geboekt = ELKE ingeplande call waarvan de call-datum in de
          // periode valt (gevoerd, no-show óf nog open). Bewust NÍET via
          // latestByLead hieronder: dat houdt per lead alleen de allerlaatste
          // call over, waardoor een call die in deze week stond maar daarna
          // opnieuw werd ingepland volledig uit de week-telling verdween (week 30
          // toonde zo 1 i.p.v. 4). Dedupen op lead + call-datum, zodat twee
          // movements voor dezelfde afspraak niet dubbel tellen maar een echt
          // tweede moment op een andere datum wél.
          const bookedSeen = new Set()
          ;(schedRows || []).forEach(r => {
            if (!r.lead_id || !r.call_date) return
            // Een verplaatste afspraak telt niet mee: hij staat verderop nog een
            // keer op zijn nieuwe datum. Dedupen op lead + call-datum ving dat
            // niet, want na het verplaatsen zijn de datums juist verschillend.
            if (r.outcome_type === 'rescheduled') return
            if (r.call_date < startDate || r.call_date > endDate) return
            const key = `${r.lead_id}|${r.call_date}`
            if (bookedSeen.has(key)) return
            bookedSeen.add(key)
            funnel.callBooked.count++
            funnel.callBooked.leads.push({ id: r.id, leadId: r.lead_id, name: r.lead_name || 'Unknown', at: r.call_date, from: r.from_section_title || null, to: r.to_section_title || null })
          })

          const latestByLead = new Map()
          ;(schedRows || []).forEach(r => {
            if (!r.lead_id) return
            // Ook hier de verhuisde afspraken overslaan. Dit ging meestal al
            // goed omdat de nieuwe call later valt en dus "de laatste" is, maar
            // verplaats je een call naar VOREN, dan blijft de oude rij de
            // laatste op call_date en werd de lead als no-show geteld.
            if (r.outcome_type === 'rescheduled') return
            const prev = latestByLead.get(r.lead_id)
            if (!prev || r.call_date > prev.call_date ||
                (r.call_date === prev.call_date && r.moved_at > prev.moved_at)) {
              latestByLead.set(r.lead_id, r)
            }
          })
          latestByLead.forEach(r => {
            const inPeriod = r.call_date >= startDate && r.call_date <= endDate
            // Afgezegde calls (outcome_type='cancelled') tellen NIET als no-show —
            // de lead heeft netjes afgezegd, niet "niet komen opdagen".
            if (r.call_happened === false && r.outcome_type !== 'cancelled' && inPeriod) {
              funnel.noShow.count++
              funnel.noShow.leads.push({ leadId: r.lead_id, name: r.lead_name || 'Unknown', at: r.call_date, to: 'No Show' })
            }
          })
        }
      } catch (e) { console.warn('noShow/booked count failed:', e?.message) }

      return funnel
    } catch (error) {
      console.error('❌ Get range funnel stats failed:', error)
      return {
        replied: { count: 0, leads: [] }, conversation: { count: 0, leads: [] },
        callProposed: { count: 0, leads: [] }, callScheduled: { count: 0, leads: [] },
        callBooked: { count: 0, leads: [] },
        callHeld: { count: 0, leads: [] },
        sale: { count: 0, leads: [], omzet: 0, toegezegd: 0, posten: [] }, noShow: { count: 0, leads: [] },
        callRejected: { count: 0, leads: [], reasons: {} },
        saleLost: { count: 0, leads: [], reasons: {} },
        notSuitable: { count: 0, leads: [] },
      }
    }
  }

  // Zet de order-waarde (omzet) op de meest recente movement van een lead —
  // aangeroepen wanneer een lead naar een sale-sectie is verplaatst.
  // `reservation` is optioneel: { isReservation, amount, dueDate }. Zonder dat
  // veld verandert er niets aan het bestaande gedrag.
  async setMovementOrderValue(leadId, orderValue, paymentType = null, durationMonths = null, partnerSharePct = undefined, reservation = undefined, sale = undefined) {
    try {
      const { data: rows } = await this.db.supabase
        .from('lead_movements').select('id')
        .eq('lead_id', leadId).is('reverted_at', null)
        .order('moved_at', { ascending: false }).limit(1)
      const movId = rows?.[0]?.id
      if (!movId) return { error: 'geen movement gevonden' }
      const patch = { order_value: orderValue }
      // Soort sale. 'challenge' is money-back-geld: het staat op de rekening
      // maar de klant kan het terugvragen, dus het telt pas als omzet zodra de
      // status op 'behouden' staat — en er gaat tot die tijd geen commissie
      // overheen. Zie de omzet- en partnerberekeningen verderop.
      if (sale !== undefined && sale) {
        // Is het geld binnen? Niet meegegeven = ja (zo werkte het altijd).
        if (sale.paymentReceived !== undefined) patch.payment_received = !!sale.paymentReceived
        if (sale.saleKind) patch.sale_kind = sale.saleKind
        if (sale.saleKind === 'challenge') {
          patch.challenge_status = sale.challenge?.status || 'open'
          patch.challenge_deadline = sale.challenge?.deadline || null
        } else if (sale.saleKind === 'coaching') {
          patch.challenge_status = null
          patch.challenge_deadline = null
        }
      }
      // Betaalwijze (vooruitbetaald/maandelijks) + looptijd, zodat we later de
      // cashflow kunnen berekenen (wanneer komt hoeveel binnen).
      if (paymentType !== undefined) patch.payment_type = paymentType
      if (durationMonths !== undefined) patch.duration_months = durationMonths
      // Partner-aandeel (percentage). null/leeg = geen split.
      if (partnerSharePct !== undefined) {
        const pct = partnerSharePct === null || partnerSharePct === '' ? null : Number(partnerSharePct)
        patch.partner_share_pct = (pct != null && !isNaN(pct)) ? pct : null
      }
      // Reservering: order_value blijft de VOLLEDIGE waarde en telt gewoon mee
      // in de omzet. Dit legt alleen vast wat er nu binnen is en wanneer de rest
      // komt, zodat je het kunt opvolgen.
      if (reservation !== undefined) {
        if (reservation && reservation.isReservation) {
          const bedrag = Number(reservation.amount)
          patch.is_reservation = true
          patch.reservation_amount = (!isNaN(bedrag) && bedrag > 0) ? bedrag : 50
          patch.payment_due_date = reservation.dueDate || null
        } else {
          patch.is_reservation = false
          patch.reservation_amount = null
          patch.payment_due_date = null
        }
      }
      const { error } = await this.db.supabase
        .from('lead_movements').update(patch).eq('id', movId)
      return { error }
    } catch (error) {
      console.error('❌ setMovementOrderValue failed:', error)
      return { error }
    }
  }

  // Closes waar het geld nog niet binnen is: je hebt een ja, je wacht op de
  // betaling. Deze staan in het calls-venster onder een eigen tabblad, zodat je
  // ze niet kwijtraakt tussen de leads die wél betaald hebben.
  async getAwaitingPayment(coachId = null) {
    try {
      // _v2 geeft ook onbetaalde verlengingen (Coach Inzicht / Einde traject / Business OS).
      // Valt terug op de oude als v2 er (nog) niet is.
      let { data, error } = await this.db.supabase
        .rpc('get_awaiting_payment_v2', { p_coach_id: coachId })
      if (error) ({ data, error } = await this.db.supabase.rpc('get_awaiting_payment', { p_coach_id: coachId }))
      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ getAwaitingPayment failed:', error)
      return []
    }
  }

  // Betaling binnen: bedrag en voorwaarden op de sale-rij zetten en 'm als
  // betaald markeren. Vanaf dat moment telt hij mee in de omzet.
  async markSalePaid(movementId, sale = {}) {
    try {
      const patch = { payment_received: true }
      // Je kunt in hetzelfde formulier ook alleen het bedrag vastleggen en
      // zeggen dat het geld nóg niet binnen is; dan blijft hij openstaan.
      if (sale.paymentReceived === false) patch.payment_received = false
      if (sale.value !== undefined && sale.value !== null) patch.order_value = sale.value
      if (sale.paymentType !== undefined) patch.payment_type = sale.paymentType
      if (sale.durationMonths !== undefined) patch.duration_months = sale.durationMonths
      if (sale.partnerSharePct !== undefined) {
        const pct = sale.partnerSharePct === null || sale.partnerSharePct === '' ? null : Number(sale.partnerSharePct)
        patch.partner_share_pct = (pct != null && !isNaN(pct)) ? pct : null
      }
      if (sale.saleKind) {
        patch.sale_kind = sale.saleKind
        if (sale.saleKind === 'challenge') {
          patch.challenge_status = sale.challenge?.status || 'open'
          patch.challenge_deadline = sale.challenge?.deadline || null
        } else {
          patch.challenge_status = null
          patch.challenge_deadline = null
        }
      }
      // Aanbetaling met een restbedrag: dan is het geen kale betaling maar een
      // reservering, en blijft de rest openstaan in het reserveringen-overzicht.
      if (sale.reservation && sale.reservation.isReservation) {
        const bedrag = Number(sale.reservation.amount)
        patch.is_reservation = true
        patch.reservation_amount = (!isNaN(bedrag) && bedrag > 0) ? bedrag : 50
        patch.payment_due_date = sale.reservation.dueDate || null
        patch.payment_received = false
      }
      const { error } = await this.db.supabase
        .from('lead_movements').update(patch).eq('id', movementId)
      if (error) throw error
      return { success: true }
    } catch (error) {
      console.error('❌ markSalePaid failed:', error)
      return { success: false, error: error?.message || 'Opslaan mislukt' }
    }
  }

  // Openstaande reserveringen: sales waar het restbedrag nog moet komen.
  async getOpenReservations(coachId = null) {
    try {
      const { data, error } = await this.db.supabase
        .rpc('get_open_reservations', { p_coach_id: coachId })
      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ getOpenReservations failed:', error)
      return []
    }
  }

  // Restbedrag binnen → reservering afvinken.
  async markReservationPaid(movementId) {
    try {
      const { error } = await this.db.supabase
        .from('lead_movements').update({ payment_received: true }).eq('id', movementId)
      return { error }
    } catch (error) {
      console.error('❌ markReservationPaid failed:', error)
      return { error }
    }
  }

  // Zet de afwijzings-reden op de meest recente movement van een lead —
  // aangeroepen wanneer een lead naar een "Call afgewezen"-sectie is verplaatst.
  async setMovementRejectionReason(leadId, reason) {
    try {
      const { data: rows } = await this.db.supabase
        .from('lead_movements').select('id')
        .eq('lead_id', leadId).is('reverted_at', null)
        .order('moved_at', { ascending: false }).limit(1)
      const movId = rows?.[0]?.id
      if (!movId) return { error: 'geen movement gevonden' }
      const { error } = await this.db.supabase
        .from('lead_movements').update({ rejection_reason: reason || null }).eq('id', movId)
      return { error }
    } catch (error) {
      console.error('❌ setMovementRejectionReason failed:', error)
      return { error }
    }
  }

  // ── REVENUE / CASHFLOW ──────────────────────────────────────────────────
  // Berekent op basis van alle sales (order_value + payment_type + looptijd):
  //   - mrr:           maandelijks terugkerende omzet die NU loopt (som van de
  //                    maandbedragen van maandplannen die deze maand actief zijn)
  //   - activeMonthly: aantal lopende maandplannen
  //   - totalBooked:   totale geboekte contractwaarde (alle sales)
  //   - months:        cashflow-projectie per maand (vooruitbetaald = alles in de
  //                    sale-maand; maandelijks = totaal/looptijd, gespreid)
  /**
   * Wat er in een periode werkelijk aan geld binnenkwam, tegenover de
   * orderwaarde die in die periode is verkocht.
   *
   * Die twee lopen uiteen zodra iemand in termijnen betaalt of eerst
   * reserveert: een order van 550 met 50 aanbetaling levert die week 50 op,
   * niet 550. Beide getallen kloppen, ze beantwoorden een andere vraag —
   * "hoeveel heb ik verkocht" tegenover "hoeveel is er binnen".
   *
   * Leunt op get_payment_schedule, dezelfde bron als het cashflow-tabblad en
   * de partner-uitbetaling, zodat de getallen niet uit elkaar kunnen lopen.
   * Die RPC geeft per betaalmoment een `komt_nog`-vlag; alleen momenten die
   * al geweest zijn tellen mee.
   *
   * Let op: dit is het betaalschema, niet een bevestigde incasso. Er is geen
   * koppeling met de bank of met Stripe — de betaling van een klant wordt
   * nergens afgevinkt. "Binnengekomen" betekent hier dus: de afgesproken
   * betaaldatum is verstreken.
   */
  // ── Opgeslagen stat-selecties (tabelweergave) ──────────────────────────────
  // Gedeeld tussen coach en teamlid: iedereen ziet dezelfde presets, zodat
  // Kersten en Marcel naar hetzelfde rijtje cijfers kijken.
  async getStatPresets() {
    const { data, error } = await this.db.supabase
      .from('stat_presets')
      .select('id, naam, keys, created_at')
      .order('created_at', { ascending: true })
    if (error) { console.warn('Presets laden mislukt:', error.message); return [] }
    return (data || []).map(r => ({ ...r, keys: Array.isArray(r.keys) ? r.keys : [] }))
  }

  async saveStatPreset({ id = null, naam, keys, userId = null }) {
    const rij = { naam: String(naam || '').trim().slice(0, 60), keys, updated_at: new Date().toISOString() }
    if (!rij.naam) return { ok: false, error: 'Geef de preset een naam' }
    if (id) {
      const { error } = await this.db.supabase.from('stat_presets').update(rij).eq('id', id)
      if (error) return { ok: false, error: error.message }
      return { ok: true, id }
    }
    const { data, error } = await this.db.supabase
      .from('stat_presets')
      .insert({ ...rij, created_by: userId })
      .select('id')
      .single()
    if (error) return { ok: false, error: error.message }
    return { ok: true, id: data?.id }
  }

  async deleteStatPreset(id) {
    const { error } = await this.db.supabase.from('stat_presets').delete().eq('id', id)
    return { ok: !error, error: error?.message }
  }

  // Klantcijfers per venster, uit één bron: de RPC klant_stand (16 nov 2026,
  // SQL in actieve-klanten.sql). Alle schermen die klanten tellen horen die
  // aan te roepen in plaats van zelf te filteren.
  //   gestart  = traject begon in dit venster
  //   verlengd = doorstap op 'betaald' gezet in dit venster (Gino → Klanten)
  //   gestopt  = account ging in dit venster op slot; wie nooit betaalde
  //              (clients.niet_betalend) telt niet mee
  //   actief   = actieve_betalende_klanten() op dit moment; in oudere
  //              vensters de teruggerekende stand op de laatste dag. Pauze telt mee
  async getRangeKlantStats(startISO, endISO) {
    try {
      const { data, error } = await this.db.supabase.rpc('klant_stand', { p_van: startISO, p_tot: endISO })
      if (error) throw error
      const nu = new Date()
      const loopt = new Date(endISO) > nu && new Date(startISO) <= nu
      const lijst = (k) => (Array.isArray(data?.[k]) ? data[k] : [])
      return {
        gestart: lijst('gestart').length, verlengd: lijst('verlengd').length, gestopt: lijst('gestopt').length,
        // Lopende periode: de stand van nu. Oudere periodes: teruggerekend naar
        // de laatste dag van die periode (actief_toen in de RPC).
        actief: loopt ? (data?.actief ?? null) : (data?.actief_toen ?? null),
        // De namen erachter, voor wie wil zien wie het zijn.
        namen: { gestart: lijst('gestart'), verlengd: lijst('verlengd'), gestopt: lijst('gestopt'), actief: lijst(loopt ? 'actief_namen' : 'actief_toen_namen') },
      }
    } catch (e) {
      console.warn('Klantcijfers laden mislukt:', e?.message)
      return null
    }
  }

  async getRangeCashCollected(coachId, startISO, endISO) {
    // Los van de betalingen: valt de RPC hieronder om, dan blijven deze staan.
    const klant = await this.getRangeKlantStats(startISO, endISO)
    try {
      // Het venster is [start, end) — de RPC is inclusief aan beide kanten,
      // dus een dag eraf, anders telt de eerste dag van de volgende week mee.
      const tot = new Date(endISO); tot.setDate(tot.getDate() - 1)
      const { data, error } = await this.db.supabase.rpc('get_payment_schedule', {
        p_coach_id: coachId || null,
        p_van: lokaleDag(startISO),
        p_tot: lokaleDag(tot),
      })
      if (error) throw error
      // komt_nog is in de RPC strikt toekomstig: een betaling met de datum van
      // vandaag (zoals een sale die je vandaag vooruitbetaald sluit) telt dus
      // mee in Binnengekomen, niet in Verwacht.
      const regels = (data || []).filter(r => !r.komt_nog)
      return {
        klant,
        bedrag: regels.reduce((som, r) => som + (Number(r.bedrag) || 0), 0),
        aantal: regels.length,
        // De losse betalingen, voor het uitlegvenster bij Binnengekomen.
        posten: regels.map(r => ({ naam: r.lead_name || 'Onbekend', bedrag: Number(r.bedrag) || 0, datum: r.datum, soort: r.soort || null })),
        // Wat er in dit venster nog moet komen; handig voor de tooltip.
        verwacht: (data || []).filter(r => r.komt_nog)
          .reduce((som, r) => som + (Number(r.bedrag) || 0), 0),
      }
    } catch (e) {
      console.error('Binnengekomen bedrag laden mislukt:', e)
      return klant ? { klant } : null
    }
  }

  // Pauzes per sale (movement id → pauzes), voor cashflow en uitbetaling.
  async laadSalePauzes() {
    const { data } = await this.db.supabase.rpc('sale_pauzes_team').then(r => r, () => ({ data: [] }))
    return Object.fromEntries((data || []).map(r => [r.movement_id, r.pauzes]))
  }

  async getRevenueProjection(coachId, monthsAhead = 12, monthsBehind = 5) {
    try {
      const pauzesVan = await this.laadSalePauzes()
      const { data } = await this.db.supabase
        .from('lead_movements')
        .select('id, order_value, payment_type, duration_months, moved_at, is_reservation, reservation_amount, payment_due_date, sale_kind, challenge_status, payment_received, lead_name, outcome_type')
        .not('order_value', 'is', null)
        .is('reverted_at', null)
        // Teruggegeven challenge-geld is nooit binnengekomen; dat hoort niet in
        // een cashflow-overzicht. Openstaand challenge-geld staat er wel in —
        // het stáát op de rekening — maar telt niet mee voor de uitbetaling aan
        // de partner (zie getPartnerPayouts).
        // Uitgesteld (start/betaling onzeker) telt evenmin mee.
        .or('challenge_status.is.null,challenge_status.not.in.(terugbetaald,uitgesteld)')
      // Een ja is nog geen geld. Sales waarvan de betaling nog moet komen
      // (payment_received = false, en geen reservering waarbij al iets binnen
      // is) horen niet in een cashflow-overzicht: ze staan apart als
      // "toegezegd", zodat je ziet wat je nog moet ophalen zonder dat het je
      // omzet opblaast.
      const alles = (data || []).map(r => ({
        total: Number(r.order_value) || 0,
        betaald: r.payment_received === true || r.is_reservation === true,
        naam: r.lead_name || 'Lead',
        // Soort voor de lijst "Recente betalingen": nieuw, verlenging of upsell.
        soort: r.outcome_type === 'verlenging' ? 'verlenging' : r.outcome_type === 'upsell' ? 'upsell' : 'nieuw',
        // Bron voor het omzetscherm: waar komt het geld vandaan.
        bron: r.sale_kind === 'challenge' ? 'challenge'
          : r.outcome_type === 'verlenging' ? 'verlenging'
          : r.outcome_type === 'upsell' ? 'vervolg' : 'coaching',
        // Challenge-geld dat nog terug kan: het staat op de rekening, maar is
        // nog niet van ons. In de grafiek krijgt dat deel een eigen kleur.
        challenge: r.sale_kind === 'challenge' && r.challenge_status !== 'behouden',
        type: r.payment_type || 'prepaid',
        months: Math.max(1, Number(r.duration_months) || 1),
        date: new Date(r.moved_at),
        // Reservering: nu komt alleen het aanbetaalde bedrag binnen, de rest op
        // de afgesproken datum. Dit tabblad is een CASHFLOW-overzicht, dus dan
        // hoort het restbedrag in de maand van die datum te staan — niet in de
        // maand van de sale. (De "Omzet"-stat in de weekstats blijft wél op de
        // sale-datum tellen; dat is bewust, zie SaleValueModal.)
        reservering: r.is_reservation ? Math.max(0, Number(r.reservation_amount) || 0) : 0,
        // Betaaldatum telt ook buiten een reservering (24 nov 2026, verlenging die later ingaat):
        // termijnen starten op payment_due_date, net als get_payment_schedule; een toegezegd bedrag
        // staat in de maand waarin het verwacht wordt. Betaald in één keer blijft op de boekdatum.
        // Altijd de betaaldatum als die er is, ook bij in één keer betaald: zo telt get_payment_schedule
        // (Business OS "binnen") het ook. Anders viel bv. een verlenging geboekt op 30 okt en betaald op
        // 27 nov hier in oktober en daar in november (24 nov 2026, Kersten: overal hetzelfde bedrag).
        restDatum: r.payment_due_date ? new Date(r.payment_due_date) : null,
        isReservering: !!r.is_reservation,
        pauzes: pauzesVan[r.id] || null,
      })).filter(s => s.total > 0 && !isNaN(s.date?.getTime?.()))

      const sales = alles.filter(s => s.betaald)
      const openstaand = alles.filter(s => !s.betaald)

      const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const startOfMonth = (d, add = 0) => new Date(d.getFullYear(), d.getMonth() + add, 1)

      // Cashflow per maand opbouwen. `cashChallenge` houdt bij welk deel van
      // een maand uit money-back-geld bestaat, `cashPending` wat er is
      // toegezegd maar nog niet betaald — dat laatste staat los van de omzet
      // en wordt in de grafiek gestippeld getekend.
      const cash = {}
      const cashChallenge = {}
      const cashPending = {}
      const verdeel = (s, boek) => {
        // Bij een reservering valt de aanbetaling nu, en start de rest pas op de
        // afgesproken betaaldatum. Zonder geldige datum valt alles terug op het
        // oude gedrag (alles op de sale-datum).
        const heeftRest = s.restDatum && !isNaN(s.restDatum.getTime())
        const restBedrag = heeftRest ? Math.max(0, s.total - s.reservering) : s.total
        const restStart = heeftRest ? s.restDatum : s.date

        if (heeftRest && s.reservering > 0) {
          boek(monthKey(s.date), s.reservering, 'Aanbetaling', s.date)
        }
        if (restBedrag <= 0) return

        if (s.type === 'monthly' && s.months > 1) {
          const per = restBedrag / s.months
          for (let i = 0; i < s.months; i++) {
            const d = new Date(restStart.getFullYear(), restStart.getMonth() + i, Math.min(restStart.getDate(), 28))
            // Gepauzeerde termijn: telt niet tot de klant hervat.
            const nd = pauzeSchuif(i === 0 ? restStart : d, s.pauzes)
            if (!nd) continue
            boek(monthKey(nd), per, `Termijn ${i + 1} van ${s.months}`, nd)
          }
        } else {
          const nd = pauzeSchuif(restStart, s.pauzes)
          if (nd) boek(monthKey(nd), restBedrag, heeftRest && s.isReservering ? 'Restbetaling' : 'In één keer', nd)
        }
      }

      // Per maand ook de losse betalingen en het bedrag per bron, voor het
      // omzetscherm (waar komt het vandaan + alle transacties).
      const perBron = {}
      const boekingen = []
      // Binnen t/m vandaag (24 nov 2026): zelfde getal als "binnen" op Business OS
      // (get_payment_schedule zonder wat later deze maand nog komt).
      const eindVandaag = new Date(); eindVandaag.setHours(23, 59, 59, 999)
      const cashTotNu = {}
      sales.forEach(s => verdeel(s, (k, bedrag, termijn, datum) => {
        cash[k] = (cash[k] || 0) + bedrag
        if ((datum || s.date) <= eindVandaag) cashTotNu[k] = (cashTotNu[k] || 0) + bedrag
        if (s.challenge) cashChallenge[k] = (cashChallenge[k] || 0) + bedrag
        perBron[k] = perBron[k] || {}
        perBron[k][s.bron] = (perBron[k][s.bron] || 0) + bedrag
        boekingen.push({ maand: k, naam: s.naam, bedrag: Math.round(bedrag), bron: s.bron, termijn, datum: (datum || s.date).toISOString(), toegezegd: false })
      }))
      openstaand.forEach(s => verdeel(s, (k, bedrag, termijn, datum) => {
        cashPending[k] = (cashPending[k] || 0) + bedrag
        boekingen.push({ maand: k, naam: s.naam, bedrag: Math.round(bedrag), bron: s.bron, termijn, datum: (datum || s.date).toISOString(), toegezegd: true })
      }))

      // MRR nu + actieve maandplannen (maandplannen die deze maand nog lopen).
      const now = new Date()
      const curMonth = startOfMonth(now)
      let mrr = 0, activeMonthly = 0
      sales.forEach(s => {
        // Lopende betaalpauze: levert nu geen maandbedrag op.
        if (s.pauzes?.some(p => !p.tot)) return
        if (s.type === 'monthly' && s.months > 1) {
          const start = startOfMonth(s.date)
          const end = startOfMonth(s.date, s.months) // exclusief
          if (curMonth >= start && curMonth < end) { mrr += s.total / s.months; activeMonthly++ }
        }
      })

      const totalBooked = sales.reduce((a, s) => a + s.total, 0)

      // Reeks: monthsBehind terug (gerealiseerd) t/m monthsAhead vooruit (projectie).
      const months = []
      for (let i = -monthsBehind; i < monthsAhead; i++) {
        const d = startOfMonth(now, i)
        const k = monthKey(d)
        months.push({
          key: k,
          label: d.toLocaleDateString('nl-NL', { month: 'short', year: 'numeric' }),
          amount: Math.round(cash[k] || 0),
          binnenTotNu: Math.round(cashTotNu[k] || 0),
          challengeAmount: Math.round(cashChallenge[k] || 0),
          pendingAmount: Math.round(cashPending[k] || 0),
          perBron: Object.fromEntries(Object.entries(perBron[k] || {}).map(([b, v]) => [b, Math.round(v)])),
          isPast: i < 0,
          isCurrent: i === 0,
        })
      }

      return {
        mrr: Math.round(mrr),
        activeMonthly,
        totalBooked: Math.round(totalBooked),
        months,
        saleCount: sales.length,
        boekingen: boekingen.sort((a, b) => new Date(b.datum) - new Date(a.datum)),
        // Toegezegd, nog niet binnen. Nergens in de bedragen hierboven
        // meegeteld — dit is de lijst die je nog moet ophalen.
        toegezegdTotaal: Math.round(openstaand.reduce((a, s) => a + s.total, 0)),
        toegezegdAantal: openstaand.length,
        toegezegd: openstaand
          .sort((a, b) => b.date - a.date)
          .map(s => ({ naam: s.naam, bedrag: Math.round(s.total), datum: s.date.toISOString() })),
        // De geboekte sales zelf, zodat je onder het totaal kunt uitklappen
        // wie het zijn. Nieuwste eerst.
        sales: sales
          .slice()
          .sort((a, b) => b.date - a.date)
          .map(s => ({
            naam: s.naam,
            bedrag: Math.round(s.total),
            datum: s.date.toISOString(),
            type: s.type,
            maanden: s.months,
            challenge: !!s.challenge,
            soort: s.soort,
            reservering: s.reservering > 0,
          })),
      }
    } catch (error) {
      console.error('❌ getRevenueProjection failed:', error)
      return { mrr: 0, activeMonthly: 0, totalBooked: 0, months: [], saleCount: 0, toegezegdTotaal: 0, toegezegdAantal: 0, toegezegd: [], sales: [], boekingen: [] }
    }
  }

  // Man/vrouw-verdeling over alle (niet-verwijderde) leads. Geslacht is een
  // eigenschap van de lead, dus niet periode-gebonden. Retourneert aantallen +
  // percentages; 'unknown' = nog niet ingevuld.
  async getGenderBreakdown(coachId) {
    try {
      // Tellen via head-count queries i.p.v. rijen ophalen — anders kapt de
      // 1000-rijen-cap van PostgREST de telling af (bij 4000+ leads zag de app
      // maar een fractie van de ingevulde geslachten).
      const base = () => this.db.supabase.from('call_leads').select('*', { count: 'exact', head: true }).is('deleted_at', null)
      const [totalRes, maleRes, femaleRes] = await Promise.all([
        base(),
        base().eq('gender', 'male'),
        base().eq('gender', 'female'),
      ])
      const total = totalRes.count || 0
      const male = maleRes.count || 0
      const female = femaleRes.count || 0
      const known = male + female
      return {
        male, female, unknown: Math.max(0, total - known), total, known,
        malePct: known ? Math.round((male / known) * 100) : null,
        femalePct: known ? Math.round((female / known) * 100) : null,
      }
    } catch (e) {
      console.warn('getGenderBreakdown failed:', e?.message)
      return { male: 0, female: 0, unknown: 0, total: 0, known: 0, malePct: null, femalePct: null }
    }
  }

  // Rapport van alle 'call voorgesteld'-berichten + of ze geslaagd zijn (lead
  // bereikte de Sales Call-fase of verder ná het voorstel). Via RPC (server-side).
  async getCallProposalsReport(coachId) {
    try {
      if (!coachId) return { total: 0, reached: 0, pct: null, items: [] }
      const { data, error } = await this.db.supabase.rpc('get_call_proposals_report', { p_coach: coachId })
      if (error) throw error
      const items = (data || []).map(r => ({
        leadId: r.lead_id,
        name: r.lead_name || 'Onbekend',
        proposedAt: r.proposed_at,
        reached: r.reached === true,
        currentSection: r.current_section || 'Niet toegewezen',
        subject: r.subject || null,
        content: r.content || '',
      }))
      const reached = items.filter(i => i.reached).length
      return {
        total: items.length,
        reached,
        pct: items.length ? Math.round((reached / items.length) * 100) : null,
        items,
      }
    } catch (e) {
      console.warn('getCallProposalsReport failed:', e?.message)
      return { total: 0, reached: 0, pct: null, items: [] }
    }
  }

  // Rol van de ingelogde coach in z'n team: 'owner' | 'member' | null (solo).
  // Bepaalt wie de omzet/uitbetaal-cijfers mag zien (alleen owner/solo).
  async getMyTeamRole() {
    try {
      const { data, error } = await this.db.supabase.rpc('my_team_role')
      if (error) throw error
      return data || null
    } catch (e) {
      console.warn('getMyTeamRole failed:', e?.message)
      return null
    }
  }

  // ── CHALLENGES ──────────────────────────────────────────────────────────
  // Money-back-geld dat nog open staat. Zolang een challenge 'open' is telt hij
  // niet als omzet en gaat er geen commissie overheen; pas als je hem afrondt
  // weet je of het geld van ons is.
  async getChallenges(coachId, alleen = 'open') {
    try {
      let q = this.db.supabase
        .from('lead_movements')
        .select('id, lead_id, lead_name, order_value, partner_share_pct, moved_at, challenge_status, challenge_deadline, to_section_id, to_section_title, payment_received, is_reservation')
        .eq('sale_kind', 'challenge')
        .is('reverted_at', null)
        .order('challenge_deadline', { ascending: true, nullsFirst: false })
      if (alleen && alleen !== 'alle') q = q.eq('challenge_status', alleen)
      // Geen coach_id-filter: RLS toont de challenges van het hele team, zodat
      // Marcel ook de challenges ziet die Kersten heeft vastgelegd (en andersom).
      const { data, error } = await q
      if (error) throw error
      const vandaag = new Date().toISOString().split('T')[0]
      return (data || []).map(r => ({
        movementId: r.id,
        leadId: r.lead_id,
        leadName: r.lead_name || 'Lead',
        bedrag: Number(r.order_value) || 0,
        pct: r.partner_share_pct != null ? Number(r.partner_share_pct) : null,
        status: r.challenge_status || 'open',
        // Uitgesteld: startdatum onbekend, dus geen deadline en nooit verlopen.
        deadline: r.challenge_status === 'uitgesteld' ? null : (r.challenge_deadline || null),
        verlopen: r.challenge_status !== 'uitgesteld' && !!r.challenge_deadline && r.challenge_deadline < vandaag,
        sectionId: r.to_section_id,
        sectionTitle: r.to_section_title,
        gestart: r.moved_at,
        // Toegezegd maar nog niet betaald: staat niet op de rekening, dus ook
        // niet "in bewaring".
        betaald: r.payment_received === true || r.is_reservation === true,
      }))
    } catch (e) {
      console.error('getChallenges failed:', e)
      return []
    }
  }

  // Lead-id's met een uitgestelde sale, voor het label op de leadkaart.
  async getUitgesteldeLeadIds() {
    const { data } = await this.db.supabase
      .from('lead_movements')
      .select('lead_id')
      .eq('challenge_status', 'uitgesteld')
      .is('reverted_at', null)
      .then(r => r, () => ({ data: [] }))
    return new Set((data || []).map(r => r.lead_id).filter(Boolean))
  }

  // Een challenge afronden. 'behouden' = het geld is van ons (telt vanaf nu mee
  // in omzet én uitbetaling), 'terugbetaald' = teruggegeven, valt overal uit.
  // 'uitgesteld' = start/betaling onzeker: telt nergens mee, deadline gaat leeg.
  // Terug naar 'open' vanuit uitgesteld: geef `deadline` mee (startdatum + 42 d);
  // de sale telt dan weer mee op zijn oorspronkelijke saledatum.
  async setChallengeStatus(movementId, status, { deadline } = {}) {
    try {
      const patch = { challenge_status: status }
      if (status === 'uitgesteld') patch.challenge_deadline = null
      else if (deadline !== undefined) patch.challenge_deadline = deadline
      const { data, error } = await this.db.supabase
        .from('lead_movements')
        .update(patch)
        .eq('id', movementId)
        .select('id')
      if (error) throw error
      if (!data || data.length === 0) return { error: 'niets bijgewerkt (geen rechten op deze rij?)' }
      return { ok: true }
    } catch (e) {
      console.error('setChallengeStatus failed:', e)
      return { error: e.message }
    }
  }

  // De challenge is doorgezet naar een vervolgtraject. Dat is een nieuwe sale
  // naast de challenge — niet een verhoging ervan, want dan raak je kwijt wat
  // er oorspronkelijk voor de challenge betaald is. De challenge zelf gaat op
  // 'behouden': de klant vraagt zijn geld niet meer terug.
  async registreerVervolgtraject(challenge, { value, partnerSharePct = null, paymentType = 'prepaid', durationMonths = 1 } = {}) {
    try {
      const bedrag = Number(value)
      if (!challenge?.movementId || isNaN(bedrag) || bedrag <= 0) return { error: 'bedrag ontbreekt' }
      const { data: { user } = {} } = await this.db.supabase.auth.getUser()
      const { error: insErr } = await this.db.supabase.from('lead_movements').insert({
        lead_id: challenge.leadId,
        from_section_id: challenge.sectionId || null,
        from_section_title: challenge.sectionTitle || null,
        to_section_id: challenge.sectionId || null,
        to_section_title: challenge.sectionTitle || null,
        lead_name: challenge.leadName,
        coach_id: user?.id || null,
        outcome_type: 'upsell',
        order_value: bedrag,
        payment_type: paymentType,
        duration_months: paymentType === 'monthly' ? Math.max(1, Number(durationMonths) || 1) : 1,
        partner_share_pct: partnerSharePct != null ? Number(partnerSharePct) : null,
        sale_kind: 'coaching',
      })
      if (insErr) throw insErr
      const res = await this.setChallengeStatus(challenge.movementId, 'behouden')
      if (res?.error) return res
      return { ok: true }
    } catch (e) {
      console.error('registreerVervolgtraject failed:', e)
      return { error: e.message }
    }
  }

  // ── PARTNER-UITBETALING ─────────────────────────────────────────────────
  // Berekent per maand wat er aan de partner (bv. Marcel) toekomt: van elke
  // sale met een partner_share_pct wordt dat % van de maand-cashflow genomen
  // (vooruitbetaald = alles in de sale-maand; maandelijks = per termijn gespreid,
  // exact zoals getRevenueProjection de omzet spreidt). Vervolgens trekken we af
  // wat er al is uitbetaald (partner_payouts.amount_paid) → openstaand per maand.
  async getPartnerPayouts(coachId, monthsBehind = 5, monthsAhead = 6, fixedCosts = 250) {
    try {
      if (!coachId) return { months: [], totalOutstanding: 0 }
      const FIXED = Math.max(0, Number(fixedCosts) || 0)
      const SALE_KOLOMMEN = 'id, order_value, payment_type, duration_months, moved_at, partner_share_pct, lead_name, is_reservation, reservation_amount, payment_due_date, sale_kind, challenge_status, payment_received, outcome_type'
      const haalSales = (kolommen) => this.db.supabase
        .from('lead_movements')
        .select(kolommen)
        .not('order_value', 'is', null)
        // Geen filter op partner_share_pct meer: verlengingen werden vaak
        // zonder percentage geboekt (oorspronkelijke lead niet gevonden) en
        // vielen dan stil uit de uitbetaling. Zie `pct` hieronder.
        .is('reverted_at', null)
        // Challenge-geld dat nog terug kan: daar gaat geen commissie over.
        // Is de challenge afgerond als 'behouden', dan is het gewoon omzet en
        // telt hij hier wél mee.
        .or('sale_kind.eq.coaching,challenge_status.eq.behouden')
      const [saleNieuw, { data: paidRows }, { data: adRows }, pauzesVan, itemRes] = await Promise.all([
        haalSales(`${SALE_KOLOMMEN}, telt_mee_vanaf, borg_movement_id`),
        // Geen coach-filter: RLS geeft je eigen rijen + die van teamgenoten
        // (de owner zet de betaal-status; teamleden lezen 'm mee).
        // select('*'): vaste_lasten/adspend bestaan pas na partner-uitbetaling-vast.sql.
        this.db.supabase
          .from('partner_payouts')
          .select('*'),
        // Adspend per uitbetaalperiode: gaat net als de vaste lasten van de
        // omzet af vóór de verdeling. Handmatig of automatisch uit Meta.
        this.db.supabase
          .from('ad_spend')
          .select('period, bedrag, bron')
          .then(r => r, () => ({ data: [] })),
        this.laadSalePauzes(),
        this.db.supabase
          .from('partner_payout_items')
          .select('payout_id, movement_id, lead_name, soort, portie, datum, bedrag, partner_deel, gereconstrueerd')
          .then(r => r, error => ({ data: null, error })),
      ])
      // Vastzetten werkt zodra partner-uitbetaling-vast.sql gedraaid is. Daarvoor
      // rekent dit precies zoals het deed, zodat het scherm niet stukgaat.
      const vastzetActief = !saleNieuw.error && !itemRes.error
      const saleRows = saleNieuw.error ? (await haalSales(SALE_KOLOMMEN)).data : saleNieuw.data
      const adSpend = {}
      const adBron = {}
      ;(adRows || []).forEach(r => {
        const k = String(r.period).slice(0, 7)
        adSpend[k] = (adSpend[k] || 0) + (Number(r.bedrag) || 0)
        adBron[k] = r.bron
      })

      // Challenge-sales staan vaak onder de Instagram-naam. Hoort er een verlenging
      // bij, dan geldt de naam van de klant.
      const naamVanBorg = {}
      ;(saleRows || []).forEach(r => { if (r.borg_movement_id && r.lead_name) naamVanBorg[r.borg_movement_id] = r.lead_name })

      const sales = (saleRows || []).map(r => ({
        id: r.id,
        borg: r.sale_kind === 'challenge',
        // Uitbetaalperiode (YYYY-MM) waarin de sale meetelt. Null = nog niet:
        // de betaling is er niet of de doorstap is niet rond.
        vanaf: r.telt_mee_vanaf ? String(r.telt_mee_vanaf).slice(0, 7) : null,
        restBinnen: r.payment_received === true,
        total: Number(r.order_value) || 0,
        type: r.payment_type || 'prepaid',
        months: Math.max(1, Number(r.duration_months) || 1),
        // Verlenging zonder percentage → standaard-aandeel (50%, zelfde als
        // SaleForm). Andere sales zonder percentage blijven buiten de split.
        pct: r.partner_share_pct != null
          ? (Number(r.partner_share_pct) || 0)
          : (r.outcome_type === 'verlenging' ? STANDAARD_PARTNER_PCT : 0),
        verlenging: r.outcome_type === 'verlenging',
        date: new Date(r.moved_at),
        naam: naamVanBorg[r.id] || r.lead_name || null,
        reservering: r.is_reservation ? Math.max(0, Number(r.reservation_amount) || 0) : 0,
        // Betaaldatum telt ook buiten een reservering (24 nov 2026, verlenging die later ingaat):
        // termijnen starten op payment_due_date, net als get_payment_schedule; een toegezegd bedrag
        // staat in de maand waarin het verwacht wordt. Betaald in één keer blijft op de boekdatum.
        // Altijd de betaaldatum als die er is, ook bij in één keer betaald: zo telt get_payment_schedule
        // (Business OS "binnen") het ook. Anders viel bv. een verlenging geboekt op 30 okt en betaald op
        // 27 nov hier in oktober en daar in november (24 nov 2026, Kersten: overal hetzelfde bedrag).
        restDatum: r.payment_due_date ? new Date(r.payment_due_date) : null,
        isReservering: !!r.is_reservation,
        // Net als bij de omzet: over een ja waarvan het geld nog moet komen
        // reken je geen commissie af. Komt de betaling binnen, dan verschijnt
        // hij vanzelf in de maand waarin dat gebeurde.
        betaald: r.payment_received === true || r.is_reservation === true,
        pauzes: pauzesVan[r.id] || null,
        // Uitgesteld (start/betaling onzeker): geen commissie, telt niet mee.
        uitgesteld: r.challenge_status === 'uitgesteld',
      })).filter(s => s.total > 0 && s.pct > 0 && s.betaald && !s.uitgesteld && !isNaN(s.date?.getTime?.()))

      const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const startOfMonth = (d, add = 0) => new Date(d.getFullYear(), d.getMonth() + add, 1)

      // De uitbetaalperiode loopt van de 26e t/m de 25e, want op de 25e maak je
      // het bedrag over. Komt er daarna nog geld binnen, dan hoort dat bij de
      // VOLGENDE ronde — anders zou je een periode moeten heropenen die je net
      // hebt afgesloten. Vaste knip; staat los van het moment waarop je
      // daadwerkelijk op "Betaald" klikt (die regel zit in doelMaand).
      const UITBETAALDAG = 25
      const periodeKey = (d) => (
        d.getDate() > UITBETAALDAG
          ? monthKey(new Date(d.getFullYear(), d.getMonth() + 1, 1))
          : monthKey(d)
      )

      // Per maand: BRUTO omzet (van de split-sales) én het bruto partner-aandeel
      // opbouwen (zelfde spreiding als de omzet). De vaste lasten trekken we
      // hierna per maand van de omzet af vóór de split.
      // Placeholder; wordt hieronder gevuld uit `porties` (ontvangen omzet).
      const revenue = {}

      // Al uitbetaald per maand. Eerst ophalen, want de betaaldatum bepaalt
      // hieronder of een late sale nog in die maand valt of doorschuift.
      const paid = {}
      const paidAt = {}
      const payoutVan = {}
      const keyVanPayout = {}
      ;(paidRows || []).forEach(r => {
        const d = new Date(r.period)
        const k = monthKey(d)
        paid[k] = (paid[k] || 0) + (Number(r.amount_paid) || 0)
        paidAt[k] = r.paid_at
        payoutVan[k] = r
        keyVanPayout[r.id] = k
      })

      // Waaruit elke uitbetaling bestond. Een portie die hier staat is betaald
      // en komt nooit meer terug in de berekening.
      const itemsVan = {}
      const afgerekend = new Set()
      if (vastzetActief) {
        ;(itemRes.data || []).forEach(it => {
          const k = keyVanPayout[it.payout_id]
          if (!k) return
          ;(itemsVan[k] = itemsVan[k] || []).push(it)
          if (it.movement_id) afgerekend.add(`${it.movement_id}|${it.portie}`)
        })
      }
      const isBevroren = (k) => vastzetActief && !!paidAt[k]

      // Vaste lasten er eerst af, DAN verdelen: het partner-aandeel wordt
      // berekend over (omzet − vaste lasten). Bij meerdere %-en schaalt elk
      // aandeel evenredig mee (netto-factor = (omzet−lasten)/omzet).

      // Een maand die al is afgerekend is dicht: alles wat ERNA binnenkwam hoort
      // bij de volgende uitbetaling, niet als achterstand op een maand die je al
      // hebt betaald. Voorbeeld: augustus afgerekend om 11:41, om 16:36 komt er
      // nog een sale binnen → dat bedrag telt vanaf september.
      // De omzet-rapportage schuift NIET mee; die blijft in de maand van de sale.
      const volgendeMaand = (k) => {
        const [j, m] = k.split('-').map(Number)
        return monthKey(new Date(j, m, 1))   // m is 1-based → new Date(j, m) = maand erna
      }
      const doelMaand = (k, saleDatum) => {
        let key = k
        // Maximaal 24 stappen — puur een noodrem tegen een oneindige lus.
        for (let i = 0; i < 24; i++) {
          const betaald = paidAt[key] ? new Date(paidAt[key]) : null
          if (!betaald || saleDatum <= betaald) return key
          key = volgendeMaand(key)
        }
        return key
      }
      // Bevroren maand: alleen wat in de uitsplitsing staat hoort erbij, de rest
      // gaat naar de eerste open maand. Uitbetaling zonder uitsplitsing (gezet
      // door een oude app-versie): de datumregel, want dat bedrag is al betaald
      // en mag niet nog een keer komen.
      const openDoel = (k, datum) => {
        let key = k
        for (let i = 0; i < 24; i++) {
          if (!isBevroren(key)) return key
          if (!itemsVan[key]?.length && datum <= new Date(paidAt[key])) return null
          key = volgendeMaand(key)
        }
        return key
      }

      // Alle omzet-porties per maand, op volgorde van binnenkomst.
      // KERN: de partner wordt betaald over geld dat BINNENKOMT, niet over een
      // order die nog voldaan moet worden. Een reservering van €50 op een order
      // van €497 levert deze maand €50 op; de €447 telt pas in de maand van de
      // afgesproken betaaldatum. Zelfde spreiding als get_payment_schedule.
      //
      // `orderOmzet` blijft apart bijgehouden voor de weergave "omzet uit orders"
      // — dat is een ander getal en de UI toont ze naast elkaar.
      const porties = {}
      const orderOmzet = {}
      sales.forEach(s => {
        const share = s.pct / 100
        const heeftRest = s.restDatum && !isNaN(s.restDatum.getTime())
        const restBedrag = heeftRest ? Math.max(0, s.total - s.reservering) : s.total
        const restStart = heeftRest ? s.restDatum : s.date

        // Order-omzet in dezelfde periode-indeling (26e t/m 25e), zodat
        // "verkocht" en "ontvangen" over hetzelfde venster gaan.
        orderOmzet[periodeKey(s.date)] = (orderOmzet[periodeKey(s.date)] || 0) + s.total

        // Aanbetaling komt nu binnen.
        if (heeftRest && s.reservering > 0) {
          const k = periodeKey(s.date)
          ;(porties[k] = porties[k] || []).push({ omzet: s.reservering, share, datum: s.date, naam: s.naam, soort: 'Reservering', movementId: s.id, portie: 'reservering', telt: true, los: true, oudK: k })
        }
        if (restBedrag <= 0) return

        // De rest telt pas mee als de betaling binnen is of Kersten een maand
        // heeft gezet. Een reservering alleen is nog geen betaling.
        const restTelt = !vastzetActief || s.restBinnen || !!s.vanaf

        const delen = (s.type === 'monthly' && s.months > 1)
          ? Array.from({ length: s.months }, (_, i) => ({
              k: periodeKey(new Date(restStart.getFullYear(), restStart.getMonth() + i, restStart.getDate())),
              omzet: restBedrag / s.months,
              // Datum van díe termijn — bepaalt of 'ie nog vóór een afgeronde
              // uitbetaling viel.
              datum: new Date(restStart.getFullYear(), restStart.getMonth() + i, restStart.getDate()),
              soort: `Termijn ${i + 1} van ${s.months}`,
              portie: `termijn-${i + 1}`,
              los: false,
            }))
          : [{ k: periodeKey(restStart), omzet: restBedrag, datum: restStart, soort: s.borg ? 'Challenge-borg' : heeftRest && s.isReservering ? 'Restbetaling' : 'Vooruitbetaald', portie: 'rest', los: true }]

        // Betaalpauze: termijnen die stilstaan vallen weg, na hervatten
        // landen ze in de periode van hun nieuwe datum.
        delen.forEach(({ k: oudeK, omzet, datum: oudeDatum, soort, portie, los }) => {
          const datum = pauzeSchuif(oudeDatum, s.pauzes)
          if (!datum) return
          const oudK = s.pauzes ? periodeKey(datum) : oudeK
          // Eenmalige betaling: de gezette maand is de maand. Termijnen houden
          // hun eigen datum, maar tellen niet vóór die maand mee.
          const k = (vastzetActief && s.vanaf && (los || s.vanaf > oudK)) ? s.vanaf : oudK
          ;(porties[k] = porties[k] || []).push({ omzet, share, datum, naam: s.naam, soort: s.verlenging ? `Verlenging · ${soort.toLowerCase()}` : soort, movementId: s.id, portie, telt: restTelt, los, oudK })
        })
      })

      // Wat de oude live-regel (datum + status van nu) per maand zou geven. Alleen
      // voor het verschil-overzicht; het bepaalt geen enkele uitbetaling meer.
      const oudePorties = {}
      Object.keys(porties).forEach(k => {
        porties[k].forEach(p => {
          const naar = doelMaand(p.oudK, p.datum)
          ;(oudePorties[naar] = oudePorties[naar] || []).push(p)
        })
      })
      const lastenOver = (rij, k, doe) => {
        let rest = FIXED + (adSpend[k] || 0)
        rij.slice().sort((a, b) => a.datum - b.datum).forEach(p => {
          const aftrek = Math.min(rest, p.omzet)
          rest -= aftrek
          doe(p, (p.omzet - aftrek) * p.share)
        })
      }

      // De vaste lasten zijn een bedrag dat je ÉÉN keer per maand betaalt, niet
      // een percentage over elke sale. Ze worden daarom opgesoupeerd door wat er
      // als eerste binnenkomt. Deed je dat evenredig over de hele maand, dan
      // zou een sale ná de uitbetaling alsnog een deel van al betaalde lasten
      // meekrijgen — en klopte het bedrag dat je al overmaakte niet meer.
      // Twee verschillende getallen, en ze moeten uit elkaar gehouden worden:
      //   earned = het aandeel dat de partner VERDIENT aan de omzet van die maand
      //   owed   = wat er in die maand UITBETAALD moet worden
      // Bij een sale ná een afgeronde uitbetaling lopen die uiteen: verdiend in
      // augustus, uit te betalen in september. "Jij houdt" moet op `earned`
      // rekenen — anders lijkt het doorgeschoven bedrag jouw winst.
      // Elke portie krijgt hier zijn DEFINITIEVE periode: eerst de vaste knip op
      // de 25e (zit al in periodeKey), daarna de afvink-regel. Komt geld binnen
      // nadat je die periode hebt afgerekend, dan hoort het er in z'n geheel
      // niet meer bij — niet alleen de uitbetaling, ook de omzet zelf. Anders
      // zie je "te verdelen" oplopen in een periode die je al hebt afgesloten.
      const verschoven = []   // wat er is doorgeschoven, voor uitleg in de UI
      const definitief = {}
      const uitkomst = new Map()   // portie → open maand waar hij nu heen gaat
      Object.keys(porties).forEach(k => {
        porties[k].forEach(p => {
          if (!vastzetActief) {
            const naar = doelMaand(k, p.datum)
            ;(definitief[naar] = definitief[naar] || []).push(p)
            if (naar !== k) verschoven.push({ van: k, naar, bedrag: Math.round(p.omzet * 100) / 100, naam: p.naam })
            return
          }
          if (afgerekend.has(`${p.movementId}|${p.portie}`) || !p.telt) return
          const naar = openDoel(k, p.datum)
          uitkomst.set(p, naar)
          if (!naar) return   // hoort bij een al betaalde maand zonder uitsplitsing
          ;(definitief[naar] = definitief[naar] || []).push(p)
          if (naar !== p.oudK) verschoven.push({ van: p.oudK, naar, bedrag: Math.round(p.omzet * 100) / 100, naam: p.naam })
        })
      })
      Object.keys(porties).forEach(k => { delete porties[k] })
      Object.keys(definitief).forEach(k => { porties[k] = definitief[k] })

      // Ontvangen omzet per periode = de som van de porties die er nu in vallen.
      Object.keys(porties).forEach(k => {
        revenue[k] = porties[k].reduce((a, p) => a + p.omzet, 0)
      })

      const owed = {}
      const earned = {}
      Object.keys(porties).forEach(k => {
        lastenOver(porties[k], k, (p, netto) => {
          p.partnerDeel = Math.max(0, netto)
          if (netto <= 0) return
          // Omzet én uitbetaling zitten nu in dezelfde periode, dus deze twee
          // lopen niet meer uiteen.
          earned[k] = (earned[k] || 0) + netto
          owed[k] = (owed[k] || 0) + netto
        })
      })

      const now = new Date()
      // Omgekeerde van uitEerder: wat in deze maand binnenkwam maar in een latere periode meetelt.
      const naarLaterVan = (k) => {
        const lijst = []
        Object.keys(porties).forEach(j => {
          if (j <= k) return
          porties[j].forEach(q => { if (q.oudK === k) lijst.push({ naam: q.naam, bedrag: Math.round(q.omzet * 100) / 100, naar: j }) })
        })
        return lijst
      }
      const months = []
      let totalOutstanding = 0
      for (let i = -monthsBehind; i < monthsAhead; i++) {
        const d = startOfMonth(now, i)
        const k = monthKey(d)
        // Bevroren: het uitbetaalde bedrag staat vast, er wordt niets herrekend.
        if (isBevroren(k)) {
          const items = itemsVan[k] || []
          const rij = payoutVan[k]
          const omzet = Math.round(items.reduce((a, it) => a + (Number(it.bedrag) || 0), 0) * 100) / 100
          const bedrag = Math.round((paid[k] || 0) * 100) / 100
          const lasten = rij.vaste_lasten != null ? Number(rij.vaste_lasten) : Math.min(FIXED, omzet)
          const ads = rij.adspend != null ? Number(rij.adspend) : (adSpend[k] || 0)
          months.push({
            naarLater: naarLaterVan(k),
            key: k,
            label: d.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }),
            owed: bedrag, earned: bedrag, paid: bedrag, outstanding: 0,
            settled: true, bevroren: true,
            paidAt: paidAt[k],
            revenue: omzet,
            ontvangsten: items.slice()
              .sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || '')))
              .map(it => ({ naam: it.lead_name || 'Onbekend', bedrag: Number(it.bedrag) || 0, partnerDeel: Number(it.partner_deel) || 0, soort: it.soort || null, datum: it.datum || null })),
            gereconstrueerd: items.some(it => it.gereconstrueerd),
            orderRevenue: Math.round((orderOmzet[k] || 0) * 100) / 100,
            fixedCosts: lasten,
            adSpend: Math.round(ads * 100) / 100,
            adSpendBron: adBron[k] || null,
            netRevenue: Math.max(0, Math.round((omzet - lasten - ads) * 100) / 100),
            isPast: i < 0,
            isCurrent: i === 0,
          })
          continue
        }
        const owedM = Math.round((owed[k] || 0) * 100) / 100
        const paidM = Math.round((paid[k] || 0) * 100) / 100
        const outstanding = Math.round((owedM - paidM) * 100) / 100
        // Alleen maanden met iets te verdelen tonen (owed > 0 of al betaald).
        if (owedM <= 0 && paidM <= 0 && (earned[k] || 0) <= 0 && !(revenue[k] > 0) && !(adSpend[k] > 0)) continue
        if (i <= 0) totalOutstanding += Math.max(0, outstanding)
        const revM = Math.round((revenue[k] || 0) * 100) / 100
        months.push({
          naarLater: naarLaterVan(k),
          key: k,
          label: d.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }),
          owed: owedM,
          // Verdiend aan de omzet van DEZE maand — los van wanneer het betaald wordt.
          earned: Math.round((earned[k] || 0) * 100) / 100,
          paid: paidM,
          outstanding,
          settled: outstanding <= 0.005 && owedM > 0,
          paidAt: paidAt[k] || null,
          revenue: revM,                                       // ONTVANGEN omzet die maand
          // Deel daarvan dat eerder binnenkwam en pas nu meetelt (bv. een borg na de doorstap).
          uitEerder: Math.round((porties[k] || []).reduce((som, p) => som + (p.oudK && p.oudK < k ? p.omzet : 0), 0) * 100) / 100,
          // De losse posten waaruit `revenue` is opgebouwd — voedt de uitklap
          // onder "Ontvangen deze maand".
          ontvangsten: (porties[k] || [])
            .slice()
            .sort((a, b) => a.datum - b.datum)
            .map(p => ({
              naam: p.naam || 'Onbekend',
              bedrag: Math.round(p.omzet * 100) / 100,
              soort: p.soort || null,
              datum: p.datum instanceof Date ? lokaleDag(p.datum) : null,
              movementId: p.movementId || null,
              portie: p.portie || null,
              partnerDeel: Math.round((p.partnerDeel || 0) * 100) / 100,
              los: p.los === true,
              eerder: !!p.oudK && p.oudK < k,
            })),
          orderRevenue: Math.round((orderOmzet[k] || 0) * 100) / 100, // omzet uit orders die maand
          fixedCosts: revM > 0 ? Math.min(FIXED, revM) : 0,    // afgetrokken vaste lasten
          adSpend: Math.round((adSpend[k] || 0) * 100) / 100,
          adSpendBron: adBron[k] || null,
          netRevenue: Math.max(0, Math.round((revM - FIXED - (adSpend[k] || 0)) * 100) / 100), // te verdelen
          isPast: i < 0,
          isCurrent: i === 0,
        })
      }

      // Verschil-overzicht: per bevroren maand het uitbetaalde bedrag tegenover
      // wat de oude live-regel nu zou geven, en welke sales dat verschil maken.
      const bevrorenKeys = Object.keys(paidAt).filter(isBevroren).sort()
      const bevroren = bevrorenKeys.map(k => {
        let live = 0
        lastenOver(oudePorties[k] || [], k, (_p, netto) => { if (netto > 0) live += netto })
        const uitbetaald = Math.round((paid[k] || 0) * 100) / 100
        const regel = Math.round(live * 100) / 100
        const [j, m] = k.split('-').map(Number)
        return {
          key: k,
          label: new Date(j, m - 1, 1).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }),
          uitbetaald,
          liveRegel: regel,
          verschil: Math.round((regel - uitbetaald) * 100) / 100,
          paidAt: paidAt[k],
          heeftUitsplitsing: !!itemsVan[k]?.length,
          nietInBetaling: !itemsVan[k]?.length ? [] : (oudePorties[k] || [])
            .filter(p => !afgerekend.has(`${p.movementId}|${p.portie}`))
            .map(p => ({ naam: p.naam || 'Onbekend', bedrag: Math.round(p.omzet * 100) / 100, soort: p.soort, naar: uitkomst.get(p) || null })),
        }
      })

      // Maanden waar een sale heen kan: de eerste open periode en de drie erna.
      const laatsteBevroren = bevrorenKeys[bevrorenKeys.length - 1]
      const openPeriodes = [laatsteBevroren ? volgendeMaand(laatsteBevroren) : periodeKey(now)]
      while (openPeriodes.length < 4) openPeriodes.push(volgendeMaand(openPeriodes[openPeriodes.length - 1]))

      return { months, totalOutstanding: Math.round(totalOutstanding * 100) / 100, fixedCosts: FIXED, verschoven, vastzetActief, bevroren, openPeriodes }
    } catch (error) {
      console.error('❌ getPartnerPayouts failed:', error)
      return { months: [], totalOutstanding: 0 }
    }
  }

  // Adspend van één uitbetaalperiode handmatig zetten. Leeg = weghalen, zodat
  // de automatische Meta-koppeling het weer overneemt.
  async saveAdSpend(coachId, periodKey, bedrag) {
    try {
      if (!coachId || !periodKey) return { error: 'coach/periode ontbreekt' }
      const period = `${periodKey}-01`
      if (bedrag == null || bedrag === '') {
        const { error } = await this.db.supabase.from('ad_spend').delete().eq('coach_id', coachId).eq('period', period)
        return { error }
      }
      const { error } = await this.db.supabase.from('ad_spend').upsert(
        { coach_id: coachId, period, bedrag: Number(bedrag) || 0, bron: 'handmatig', updated_at: new Date().toISOString() },
        { onConflict: 'coach_id,period' })
      return { error }
    } catch (error) {
      console.error('❌ saveAdSpend failed:', error)
      return { error }
    }
  }

  // Markeer een maand als uitbetaald. Vanaf dat moment is hij bevroren: wat er
  // later bijkomt of verandert, telt in de eerstvolgende open maand.
  // Vastzetten: bedrag + uitsplitsing per sale in één transactie (RPC). Zonder
  // die RPC (SQL nog niet gedraaid) alleen het bedrag, zoals voorheen.
  async settlePartnerMonth(coachId, periodKey, owedNow, maand = null) {
    try {
      if (!coachId || !periodKey) return { error: 'coach/periode ontbreekt' }
      const period = `${periodKey}-01` // YYYY-MM → YYYY-MM-01
      if (maand) {
        const { error: rpcFout } = await this.db.supabase.rpc('partner_uitbetaling_vastzetten', {
          p_period: period,
          p_bedrag: Number(owedNow) || 0,
          p_vaste_lasten: Number(maand.fixedCosts) || 0,
          p_adspend: Number(maand.adSpend) || 0,
          p_items: (maand.ontvangsten || []).map(o => ({
            movement_id: o.movementId, lead_name: o.naam, soort: o.soort, portie: o.portie,
            datum: o.datum, bedrag: o.bedrag, partner_deel: o.partnerDeel,
          })),
        })
        if (!rpcFout) return { error: null }
        if (rpcFout.code !== 'PGRST202') return { error: rpcFout }
      }
      const { error } = await this.db.supabase
        .from('partner_payouts')
        .upsert(
          { coach_id: coachId, period, amount_paid: Number(owedNow) || 0, paid_at: new Date().toISOString() },
          { onConflict: 'coach_id,period' }
        )
      return { error }
    } catch (error) {
      console.error('❌ settlePartnerMonth failed:', error)
      return { error }
    }
  }

  // Kersten bepaalt zelf in welke uitbetaalperiode een sale meetelt.
  async setTeltMeeVanaf(movementId, periodKey) {
    try {
      if (!movementId || !periodKey) return { error: 'sale/periode ontbreekt' }
      const { data, error } = await this.db.supabase
        .from('lead_movements')
        .update({ telt_mee_vanaf: `${periodKey}-01` })
        .eq('id', movementId)
        .select('id')
      if (error) return { error }
      if (!data?.length) return { error: 'niets bijgewerkt (geen rechten op deze rij?)' }
      return { error: null }
    } catch (error) {
      console.error('❌ setTeltMeeVanaf failed:', error)
      return { error }
    }
  }

  // Draai een uitbetaling terug (maand weer als openstaand tonen).
  async unsettlePartnerMonth(coachId, periodKey) {
    try {
      if (!coachId || !periodKey) return { error: 'coach/periode ontbreekt' }
      const period = `${periodKey}-01`
      const { error } = await this.db.supabase
        .from('partner_payouts')
        .delete().eq('coach_id', coachId).eq('period', period)
      return { error }
    } catch (error) {
      console.error('❌ unsettlePartnerMonth failed:', error)
      return { error }
    }
  }

  // ── KPI-DOELEN ──────────────────────────────────────────────────────────
  // Per coach een dag- én week-doel per stat (lead_kpi_targets). Retourneert
  // een map { stat_key: { day, week } } zodat de stats-bar en -modal 'm direct
  // kunnen gebruiken. Faalt de query, dan geven we een lege map terug.
  async getKpiTargets(coachId) {
    try {
      if (!coachId) return {}
      const { data, error } = await this.db.supabase
        .from('lead_kpi_targets')
        .select('stat_key, day_target, week_target')
        .eq('coach_id', coachId)
      if (error) throw error
      const map = {}
      ;(data || []).forEach(r => {
        map[r.stat_key] = {
          day: r.day_target != null ? Number(r.day_target) : null,
          week: r.week_target != null ? Number(r.week_target) : null,
        }
      })
      return map
    } catch (error) {
      console.error('❌ getKpiTargets failed:', error)
      return {}
    }
  }

  // Slaat een lijst doelen op: [{ stat_key, day_target, week_target }, ...].
  // Upsert per (coach_id, stat_key); lege waarden worden als null bewaard.
  async saveKpiTargets(coachId, targets) {
    try {
      if (!coachId || !Array.isArray(targets)) return { error: 'ongeldige input' }
      const rows = targets.map(t => ({
        coach_id: coachId,
        stat_key: t.stat_key,
        day_target: (t.day_target === '' || t.day_target == null) ? null : Number(t.day_target),
        week_target: (t.week_target === '' || t.week_target == null) ? null : Number(t.week_target),
        updated_at: new Date().toISOString(),
      }))
      const { error } = await this.db.supabase
        .from('lead_kpi_targets')
        .upsert(rows, { onConflict: 'coach_id,stat_key' })
      return { error }
    } catch (error) {
      console.error('❌ saveKpiTargets failed:', error)
      return { error }
    }
  }

  // Doel-omzet per maand. Ligt in dezelfde doelen-tabel als de dag- en
  // weekdoelen (stat_key 'omzet'), zodat er niet nog een tabel bijkomt voor
  // één getal. null = geen doel gesteld.
  async getMaandOmzetDoel(coachId) {
    try {
      if (!coachId) return null
      const { data, error } = await this.db.supabase
        .from('lead_kpi_targets')
        .select('month_target')
        .eq('coach_id', coachId)
        .eq('stat_key', 'omzet')
        .maybeSingle()
      if (error) throw error
      const n = data?.month_target
      return (n == null || n === '') ? null : Number(n)
    } catch (error) {
      console.error('❌ getMaandOmzetDoel failed:', error)
      return null
    }
  }

  async saveMaandOmzetDoel(coachId, bedrag) {
    try {
      if (!coachId) return { error: 'geen coach' }
      const n = (bedrag === '' || bedrag == null) ? null : Number(bedrag)
      const { error } = await this.db.supabase
        .from('lead_kpi_targets')
        .upsert(
          { coach_id: coachId, stat_key: 'omzet', month_target: (n != null && !isNaN(n) && n > 0) ? n : null, updated_at: new Date().toISOString() },
          { onConflict: 'coach_id,stat_key' },
        )
      return { error }
    } catch (error) {
      console.error('❌ saveMaandOmzetDoel failed:', error)
      return { error }
    }
  }

  // Draai één funnel-verplaatsing terug vanuit de stats-drill-down. We zetten
  // een soft-stempel (reverted_at) zodat de movement uit de tellingen verdwijnt
  // maar de rij bewaard blijft (omkeerbaar). Bij terugdraaien wordt de lead OOK
  // fysiek teruggezet naar de sectie waar 'ie vandaan kwam (from_section_id) —
  // maar alleen als 'ie sindsdien niet ergens anders heen is verplaatst. Het bord
  // ververst vanzelf via de realtime-subscription op lead_section_items.
  // Geef revert=false mee om het terugdraaien ongedaan te maken (alleen stats).
  async revertMovement(movementId, revert = true) {
    try {
      if (!movementId) return { success: false, error: 'geen movement-id' }

      // Movement ophalen — nodig om de lead terug te kunnen plaatsen.
      const { data: mov } = await this.db.supabase
        .from('lead_movements')
        .select('lead_id, from_section_id, from_section_title, to_section_id, to_section_title')
        .eq('id', movementId)
        .maybeSingle()

      // Soft-stempel voor de statistiek.
      const { error } = await this.db.supabase
        .from('lead_movements')
        .update({ reverted_at: revert ? new Date().toISOString() : null })
        .eq('id', movementId)
      if (error) throw error

      // Kaart fysiek terugzetten naar de vorige sectie (alleen bij terugdraaien).
      let movedBack = false
      if (revert && mov?.lead_id && mov?.from_section_id) {
        const { data: cur } = await this.db.supabase
          .from('lead_section_items')
          .select('section_id')
          .eq('lead_id', mov.lead_id)
          .maybeSingle()
        // Alleen terugzetten als 'ie nog in de doelsectie van deze move staat.
        if (cur && cur.section_id === mov.to_section_id) {
          const { error: moveErr } = await this.db.supabase
            .from('lead_section_items')
            .update({
              section_id: mov.from_section_id,
              position: 0,
              moved_at: new Date().toISOString(),
              previous_section_id: mov.to_section_id,
              previous_section_title: mov.to_section_title || null,
              previous_section_color: null,
              moved_to_stale_at: null,
            })
            .eq('lead_id', mov.lead_id)
          if (moveErr) console.warn('Revert: kaart terugzetten mislukt:', moveErr.message)
          else movedBack = true
        }
      }

      return { success: true, reverted: revert, movedBack }
    } catch (error) {
      console.error('❌ Revert movement failed:', error)
      return { success: false, error: error.message }
    }
  }

  async deleteMovement(movementId) {
    try {
      if (!movementId) return { success: false, error: 'geen movement-id' }
      const { error } = await this.db.supabase
        .from('lead_movements')
        .delete()
        .eq('id', movementId)
      if (error) throw error
      return { success: true }
    } catch (error) {
      console.error('❌ Delete movement failed:', error)
      return { success: false, error: error.message }
    }
  }

  // Breakdown of new leads grouped by source within [start, end). Returns
  // two arrays — by outreach campaign and by lead magnet — each with
  // counts of total new leads in the window and how many of those reached
  // a call sectie (call_proposed or call_scheduled).
  async getRangeLeadSources(coachId, startISO, endISO) {
    try {
      // Pull leads created in the window. Gepagineerd (i.p.v. de 1000-rijen-cap
      // van PostgREST) — anders miste de bron-breakdown bij >1000 nieuwe leads
      // het grootste deel (bv. de "geen bron"-groep alleen al >1900/maand). Geen
      // coach_id-filter → RLS neemt ook team-leads mee, net als de andere stats.
      const leads = await this._fetchAllRows(() => this.db.supabase
        .from('call_leads')
        .select('id, created_at, outreach_campaign_id, source_lead_magnet_id, followup_count, reply_count, first_reply_at')
        .gte('created_at', startISO)
        .lt('created_at', endISO)
        .is('deleted_at', null))

      const leadIds = (leads || []).map(l => l.id)

      // Per-lead stage flags so we can break down each source by funnel
      // stage. Order matters: callProposed is checked BEFORE callScheduled
      // (same convention as getRangeFunnelStats) so "Call voorgesteld"
      // doesn't accidentally count as scheduled.
      const stageKeywords = [
        { key: 'replied',       words: ['replied', 'gereageerd', 'reactie', 'response', 'antwoord'] },
        { key: 'callProposed',  words: ['voorgesteld', 'voorstel'] },
        { key: 'callScheduled', words: ['sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting'] },
        { key: 'sale',          words: ['sale', 'verkocht', 'klant', 'client', 'gewonnen', 'won', 'deal'] },
      ]
      // perLeadStages[leadId] = { replied, callProposed, callScheduled, sale }
      const perLeadStages = new Map()
      const reachedCall = new Set()
      if (leadIds.length > 0) {
        // Chunk de .in()-query — met duizenden lead-ids wordt de URL anders te
        // lang. Per batch de movements in het venster ophalen.
        const moves = []
        const movBatches = []
        for (let i = 0; i < leadIds.length; i += 300) {
          const chunk = leadIds.slice(i, i + 300)
          movBatches.push(this.db.supabase
            .from('lead_movements')
            .select('lead_id, to_section_title, moved_at')
            .in('lead_id', chunk)
            .gte('moved_at', startISO)
            .lt('moved_at', endISO))
        }
        ;(await Promise.all(movBatches)).forEach(({ data }) => { if (data) moves.push(...data) })
        ;(moves || []).forEach(m => {
          const t = (m.to_section_title || '').toLowerCase()
          if (NEGATIVE_FUNNEL_WORDS.some(w => t.includes(w))) return
          for (const stage of stageKeywords) {
            if (stage.words.some(k => t.includes(k))) {
              const entry = perLeadStages.get(m.lead_id) || { replied: 0, callProposed: 0, callScheduled: 0, sale: 0 }
              entry[stage.key] = 1
              perLeadStages.set(m.lead_id, entry)
              if (stage.key === 'callProposed' || stage.key === 'callScheduled') {
                reachedCall.add(m.lead_id)
              }
              break
            }
          }
        })
      }

      // Lookup names for campaigns + magnets we actually touched
      const campIds = [...new Set((leads || []).map(l => l.outreach_campaign_id).filter(Boolean))]
      const magnetIds = [...new Set((leads || []).map(l => l.source_lead_magnet_id).filter(Boolean))]
      const [{ data: camps }, { data: mags }] = await Promise.all([
        campIds.length ? this.db.supabase.from('outreach_campaigns').select('id, name, variant_tag, message_text, platform, purpose').in('id', campIds) : { data: [] },
        magnetIds.length ? this.db.supabase.from('lead_magnets').select('id, name, description').in('id', magnetIds) : { data: [] },
      ])
      const campMap = new Map((camps || []).map(c => [c.id, c]))
      const magMap = new Map((mags || []).map(m => [m.id, m]))

      const campStats = new Map() // id → { name, total, reached }
      const magStats = new Map()
      let noSourceTotal = 0
      let noSourceReached = 0

      const emptyStages = () => ({ replied: 0, callProposed: 0, callScheduled: 0, sale: 0 })
      const noSourceStages = emptyStages()
      let noSourceFollowups = 0
      let noSourceReplied = 0
      let noSourceFollowed = 0
      ;(leads || []).forEach(l => {
        const stages = perLeadStages.get(l.id) || emptyStages()
        const reached = reachedCall.has(l.id) ? 1 : 0
        const fc = l.followup_count || 0
        // Source breakdown — count a lead as "responded" only on the
        // first-reply stamp, same convention as the global metrics.
        const repliedOne = l.first_reply_at ? 1 : 0
        const followedOne = fc > 0 ? 1 : 0
        if (l.outreach_campaign_id) {
          const c = campMap.get(l.outreach_campaign_id)
          const entry = campStats.get(l.outreach_campaign_id) || {
            id: l.outreach_campaign_id,
            name: c ? `${c.name}${c.variant_tag ? ` · ${c.variant_tag}` : ''}` : 'Onbekende campagne',
            messageText: c?.message_text || null,
            platform: c?.platform || null,
            purpose: c?.purpose || null,
            total: 0, reached: 0, followupCount: 0,
            repliedLeads: 0, followedLeads: 0,
            stages: emptyStages(),
          }
          entry.total += 1
          entry.reached += reached
          entry.followupCount += fc
          entry.repliedLeads  += repliedOne
          entry.followedLeads += followedOne
          entry.stages.replied       += stages.replied
          entry.stages.callProposed  += stages.callProposed
          entry.stages.callScheduled += stages.callScheduled
          entry.stages.sale          += stages.sale
          campStats.set(l.outreach_campaign_id, entry)
        } else if (l.source_lead_magnet_id) {
          const m = magMap.get(l.source_lead_magnet_id)
          const entry = magStats.get(l.source_lead_magnet_id) || {
            id: l.source_lead_magnet_id,
            name: m?.name || 'Onbekende lead magnet',
            description: m?.description || null,
            total: 0, reached: 0, followupCount: 0,
            repliedLeads: 0, followedLeads: 0,
            stages: emptyStages(),
          }
          entry.total += 1
          entry.reached += reached
          entry.followupCount += fc
          entry.repliedLeads  += repliedOne
          entry.followedLeads += followedOne
          entry.stages.replied       += stages.replied
          entry.stages.callProposed  += stages.callProposed
          entry.stages.callScheduled += stages.callScheduled
          entry.stages.sale          += stages.sale
          magStats.set(l.source_lead_magnet_id, entry)
        } else {
          noSourceTotal += 1
          noSourceReached += reached
          noSourceFollowups += fc
          noSourceReplied  += repliedOne
          noSourceFollowed += followedOne
          noSourceStages.replied       += stages.replied
          noSourceStages.callProposed  += stages.callProposed
          noSourceStages.callScheduled += stages.callScheduled
          noSourceStages.sale          += stages.sale
        }
      })

      const sortByTotal = (a, b) => b.total - a.total
      return {
        campaigns: [...campStats.values()].sort(sortByTotal),
        magnets:   [...magStats.values()].sort(sortByTotal),
        noSource:  {
          total: noSourceTotal, reached: noSourceReached,
          followupCount: noSourceFollowups,
          repliedLeads: noSourceReplied, followedLeads: noSourceFollowed,
          stages: noSourceStages,
        },
        totalLeads: (leads || []).length,
        totalFollowups: (leads || []).reduce((sum, l) => sum + (l.followup_count || 0), 0),
      }
    } catch (error) {
      console.error('❌ Get range lead sources failed:', error)
      return { campaigns: [], magnets: [], noSource: { total: 0, reached: 0 }, totalLeads: 0 }
    }
  }

  // All-time breakdown per outreach-campagne — ONGEACHT wanneer de lead is
  // aangemaakt. Bedoeld voor campagnes die bestaande volgers aanschrijven
  // (die leads zijn niet "nieuw in de periode", dus de bron-breakdown mist ze).
  // Groepeert ALLE campagne-getagde leads op campagne, met dezelfde funnel-
  // stages als getRangeLeadSources zodat de UI SourceRow kan hergebruiken.
  // Campagne-koppeling bijwerken: sluit de oude koppeling (met de opvolg-stand
  // erin) en opent een nieuwe. De RPC doet beide in één keer, zodat een lead
  // nooit twee open koppelingen heeft.
  async tagLeadCampaign(leadId, campaignId, atISO = null) {
    if (!leadId || !campaignId) return { ok: false }
    const { data, error } = await this.db.supabase.rpc('tag_lead_campaign', {
      p_lead: leadId,
      p_campaign: campaignId,
      p_at: atISO || new Date().toISOString(),
    })
    if (error) { console.warn('Campagne-koppeling bijwerken mislukt:', error.message); return { ok: false, error: error.message } }
    return { ok: true, id: data }
  }

  // Cijfers per campagne, op basis van de KOPPELINGEN (lead_campaign_tags) en
  // niet van de huidige tag op de lead. Elke koppeling heeft een venster:
  // vanaf het campagne-bericht tot het moment dat de lead naar een volgende
  // campagne ging. Reacties en funnel-stappen tellen alleen binnen dat venster,
  // zodat de cijfers van een afgesloten campagne niet meer veranderen.
  async getCampaignBreakdown(coachId) {
    try {
      const tags = await this._fetchAllRows(() => this.db.supabase
        .from('lead_campaign_tags')
        .select('id, lead_id, campaign_id, tagged_at, untagged_at, followups_snapshot'))
      if (!tags?.length) return { campaigns: [], totalLeads: 0 }

      const leadIds = [...new Set(tags.map(t => t.lead_id))]

      // Leads (naam + huidige opvolg-teller) in brokken ophalen.
      const leadMap = new Map()
      for (let i = 0; i < leadIds.length; i += 300) {
        const chunk = leadIds.slice(i, i + 300)
        const { data } = await this.db.supabase
          .from('call_leads')
          .select('id, first_name, last_name, followup_count, deleted_at')
          .in('id', chunk)
        ;(data || []).forEach(l => leadMap.set(l.id, l))
      }

      // Reacties en verplaatsingen per brok leads. Gepagineerd: een brok van
      // 300 leads heeft al gauw meer dan 1000 verplaatsingen (gemiddeld vijf
      // per lead, plus de dagelijkse stil-sectie-sprongen), en PostgREST kapt
      // een request zonder range af op 1000 rijen. Dat gebeurde stil: de
      // afgekapte helft bevatte juist de recente stappen, waardoor "Call
      // ingepland" van tien leads terugviel naar één.
      const reactiesPerLead = new Map()
      const movPerLead = new Map()
      for (let i = 0; i < leadIds.length; i += 300) {
        const chunk = leadIds.slice(i, i + 300)
        const [rxRijen, movRijen] = await Promise.all([
          this._fetchAllRows(() => this.db.supabase
            .from('lead_reaction_events')
            .select('id, lead_id, delta, created_at')
            .in('lead_id', chunk)
            .gt('delta', 0)
            .order('id', { ascending: true })),
          this._fetchAllRows(() => this.db.supabase
            .from('lead_movements')
            .select('id, lead_id, lead_name, from_section_title, to_section_title, moved_at, call_happened, outcome_type, call_date, order_value, partner_share_pct, payment_received, reverted_at, challenge_status')
            .in('lead_id', chunk)
            .order('id', { ascending: true })),
        ])
        rxRijen.forEach(ev => {
          if (!ev.created_at) return
          const lijst = reactiesPerLead.get(ev.lead_id) || []
          lijst.push(ev.created_at)
          reactiesPerLead.set(ev.lead_id, lijst)
        })
        movRijen.forEach(m => {
          if (!m.moved_at) return
          // Uitgestelde sale telt niet mee in campagne-sales/-omzet.
          if (m.challenge_status === 'uitgesteld') return
          const lijst = movPerLead.get(m.lead_id) || []
          lijst.push(m)
          movPerLead.set(m.lead_id, lijst)
        })
      }

      const stageKeywords = [
        { key: 'callProposed',  words: ['voorgesteld', 'voorstel'] },
        { key: 'callScheduled', words: ['sales call', 'ingepland', 'scheduled', 'booking', 'afspraak', 'meeting'] },
        { key: 'sale',          words: ['sale', 'verkocht', 'klant', 'client', 'gewonnen', 'won', 'deal'] },
      ]

      const campIds = [...new Set(tags.map(t => t.campaign_id))]
      const { data: camps } = campIds.length
        ? await this.db.supabase.from('outreach_campaigns').select('id, name, variant_tag, message_text, platform, purpose').in('id', campIds)
        : { data: [] }
      const campMap = new Map((camps || []).map(c => [c.id, c]))

      const campStats = new Map()
      tags.forEach(t => {
        const lead = leadMap.get(t.lead_id)
        if (!lead || lead.deleted_at) return
        const vanaf = t.tagged_at ? new Date(t.tagged_at).getTime() : null
        const tot = t.untagged_at ? new Date(t.untagged_at).getTime() : Infinity
        const binnen = (iso) => {
          if (!iso || vanaf == null) return false
          const tijd = new Date(iso).getTime()
          return tijd >= vanaf && tijd < tot
        }

        const c = campMap.get(t.campaign_id)
        const entry = campStats.get(t.campaign_id) || {
          id: t.campaign_id,
          name: c ? `${c.name}${c.variant_tag ? ` · ${c.variant_tag}` : ''}` : 'Onbekende campagne',
          messageText: c?.message_text || null,
          platform: c?.platform || null,
          purpose: c?.purpose || null,
          total: 0, reached: 0, followupCount: 0,
          repliedLeads: 0, followedLeads: 0,
          sentCount: 0, lastSentAt: null,
          // Hoeveel koppelingen inmiddels naar een andere campagne zijn gegaan.
          afgeslotenLeads: 0,
          // Geld: orderwaarde van de sales binnen het venster, wat daarvan al
          // binnen is, en het partnerdeel (Marcel). Winst = omzet − partner.
          geld: { omzet: 0, binnen: 0, partner: 0, sales: 0 },
          // callHeld/noShow/saleLost horen erbij: een close rate over
          // ingeplande calls rekent no-shows mee als gemiste kans, terwijl je
          // alleen kunt closen op een call die je écht gevoerd hebt.
          stages: { replied: 0, callProposed: 0, callScheduled: 0, callHeld: 0, noShow: 0, sale: 0, saleLost: 0 },
          leads: { getagd: [], replied: [], callProposed: [], callScheduled: [], callHeld: [], noShow: [], sale: [], saleLost: [] },
        }

        const naam = [lead.first_name, lead.last_name].filter(Boolean).join(' ').trim() || 'Onbekend'
        entry.total += 1
        if (t.untagged_at) entry.afgeslotenLeads += 1
        if (t.tagged_at) {
          entry.sentCount += 1
          if (!entry.lastSentAt || t.tagged_at > entry.lastSentAt) entry.lastSentAt = t.tagged_at
        }
        entry.leads.getagd.push({ leadId: lead.id, name: naam, at: t.tagged_at })

        // Opvolg: voor een afgesloten koppeling de bevroren stand, anders de
        // huidige teller van de lead.
        const opvolg = t.untagged_at
          ? (Number(t.followups_snapshot) || 0)
          : (Number(lead.followup_count) || 0)
        entry.followupCount += opvolg
        if (opvolg > 0) entry.followedLeads += 1

        const eersteReactie = (reactiesPerLead.get(lead.id) || []).filter(binnen).sort()[0] || null
        if (eersteReactie) {
          entry.repliedLeads += 1
          entry.stages.replied += 1
          entry.leads.replied.push({ leadId: lead.id, name: naam, at: eersteReactie })
        }

        const gezien = {}
        // Uitkomst van de calls van deze lead binnen het tag-venster. Een lead
        // die eerst niet kwam opdagen en later wél belde, telt als gevoerd —
        // niet als allebei.
        let heeftGevoerd = false
        let gemisteCall = null
        // Eén verkoop per lead per campagne: de eerste sale-rij met een bedrag.
        let geteld = false
        ;(movPerLead.get(lead.id) || [])
          .filter(m => binnen(m.moved_at))
          .sort((a, b) => String(a.moved_at).localeCompare(String(b.moved_at)))
          .forEach(m => {
            const titel = (m.to_section_title || '').toLowerCase()

            const bedrag = Number(m.order_value) || 0
            if (!geteld && bedrag > 0 && !m.reverted_at) {
              geteld = true
              entry.geld.sales += 1
              entry.geld.omzet += bedrag
              if (m.payment_received) entry.geld.binnen += bedrag
              entry.geld.partner += bedrag * (Number(m.partner_share_pct) || 0) / 100
            }

            // Call gevoerd of niet: dat staat op de call-rij zelf, los van de
            // sectie waar de lead heen ging.
            if (m.call_happened === true && !heeftGevoerd) {
              heeftGevoerd = true
              entry.stages.callHeld += 1
              entry.leads.callHeld.push({ id: m.id, leadId: lead.id, name: m.lead_name || naam, from: m.from_section_title || null, to: m.to_section_title || null, at: m.moved_at })
            }
            // Afgezegd of verplaatst is geen no-show: de lead kwam niet
            // opdagen zonder iets te laten horen.
            if (m.call_happened === false && m.outcome_type !== 'cancelled' && m.outcome_type !== 'rescheduled' && !gemisteCall) {
              gemisteCall = { id: m.id, leadId: lead.id, name: m.lead_name || naam, from: m.from_section_title || null, to: 'No show', at: m.moved_at }
            }

            // Sale verloren staat in de negatieve woorden hieronder, dus we
            // pakken 'm ervóór.
            if (!gezien.saleLost && (titel.includes('verloren') || titel.includes('lost'))) {
              gezien.saleLost = true
              entry.stages.saleLost += 1
              entry.leads.saleLost.push({ id: m.id, leadId: lead.id, name: m.lead_name || naam, from: m.from_section_title || null, to: m.to_section_title || null, at: m.moved_at })
            }

            if (NEGATIVE_FUNNEL_WORDS.some(w => titel.includes(w))) return
            for (const stage of stageKeywords) {
              if (!stage.words.some(k => titel.includes(k))) continue
              if (gezien[stage.key]) break
              gezien[stage.key] = true
              entry.stages[stage.key] += 1
              entry.leads[stage.key].push({
                id: m.id,
                leadId: lead.id,
                name: m.lead_name || naam,
                from: m.from_section_title || null,
                to: m.to_section_title || null,
                at: m.moved_at,
              })
              break
            }
          })
        // Een no-show telt alleen als de lead binnen deze campagne nooit een
        // call heeft gevoerd; anders is het achterhaald nieuws.
        if (gemisteCall && !heeftGevoerd) {
          entry.stages.noShow += 1
          entry.leads.noShow.push(gemisteCall)
        }
        if (gezien.callProposed || gezien.callScheduled) entry.reached += 1

        campStats.set(t.campaign_id, entry)
      })

      // Adspend staat per uitbetaalperiode, niet per campagne. Daarom gaat
      // 'ie alleen van het totaal af, net als in de verdeling met Marcel.
      const { data: spendRijen } = await this.db.supabase.from('ad_spend').select('bedrag')
        .then(r => r, () => ({ data: [] }))
      const adspend = (spendRijen || []).reduce((t, r) => t + (Number(r.bedrag) || 0), 0)

      return {
        campaigns: [...campStats.values()].sort((a, b) => b.total - a.total),
        totalLeads: tags.length,
        adspend,
      }
    } catch (error) {
      console.error('❌ Get campaign breakdown failed:', error)
      return { campaigns: [], totalLeads: 0 }
    }
  }

  async getActivityHistory(coachId, days = 7) {
    try {
      const cutoffDate = new Date()
      cutoffDate.setDate(cutoffDate.getDate() - days)
      cutoffDate.setHours(0, 0, 0, 0)

      const { data: movements, error } = await this.db.supabase
        .from('lead_movements')
        .select('*')
        .gte('moved_at', cutoffDate.toISOString())
        .order('moved_at', { ascending: false })

      if (error) throw error

      const byDay = {}
      ;(movements || []).forEach(mov => {
        const day = new Date(mov.moved_at).toISOString().split('T')[0]
        if (!byDay[day]) byDay[day] = []
        byDay[day].push(mov)
      })

      return { movements: movements || [], byDay, totalMovements: movements?.length || 0 }
    } catch (error) {
      console.error('❌ Get activity history failed:', error)
      return { movements: [], byDay: {}, totalMovements: 0 }
    }
  }

async createLeadWithSection(leadData, sectionId, coachId) {
  try {
    const lead = await this.createLead({ ...leadData, coachId })
    if (sectionId && sectionId !== 'unassigned') {
      await this.moveLeadToSection(lead.id, sectionId, 0, coachId)
    }
    return lead
  } catch (error) {
    console.error('❌ Create lead with section failed:', error)
    throw error
  }
}

  async reorderSections(coachId, sectionIds) {
    try {
      await Promise.all(sectionIds.map((id, index) => this.updateSection(id, { position: index })))
      return true
    } catch (error) {
      console.error('❌ Reorder sections failed:', error)
      throw error
    }
  }

  async reorderLeadsInSection(sectionId, leadIds) {
    try {
      await Promise.all(leadIds.map((leadId, index) => 
        this.db.supabase.from('lead_section_items').update({ position: index }).eq('lead_id', leadId).eq('section_id', sectionId)
      ))
      return true
    } catch (error) {
      console.error('❌ Reorder leads failed:', error)
      throw error
    }
  }

  // ============================================================================
  // STATS & SUBSCRIPTIONS
  // ============================================================================

  async getLeadStats(coachId, dateRange = 30) {
    return await this.getLeadStatsFallback(coachId, dateRange)
  }

  async getLeadStatsFallback(coachId, dateRange) {
    try {
      // Use COUNT-only queries to avoid PostgREST's 1000-row default cap.
      const base = () => this.db.supabase
        .from('call_leads')
        .select('*', { count: 'exact', head: true })
        .is('deleted_at', null)

      const [
        { count: total },
        { count: newCount },
        { count: contacted },
        { count: scheduled },
        { count: converted },
      ] = await Promise.all([
        base(),
        base().eq('status', 'new'),
        base().eq('status', 'contacted'),
        base().eq('status', 'scheduled'),
        base().eq('status', 'converted'),
      ])

      return {
        total_leads:     total     || 0,
        new_leads:       newCount  || 0,
        contacted_leads: contacted || 0,
        scheduled_leads: scheduled || 0,
        converted_leads: converted || 0,
        conversion_rate: total > 0 ? Math.round(((converted || 0) / total) * 100) : 0,
        leads_by_source: {},
      }
    } catch (error) {
      return { total_leads: 0, new_leads: 0, contacted_leads: 0, scheduled_leads: 0, converted_leads: 0, conversion_rate: 0, leads_by_source: {} }
    }
  }

  async bulkUpdateStatus(leadIds, newStatus, coachId) {
    try {
      const updates = { status: newStatus, last_touched: new Date().toISOString() }
      if (coachId) updates.coach_id = coachId
      if (newStatus === 'scheduled') updates.scheduled_at = new Date().toISOString()
      if (newStatus === 'converted') updates.conversion_date = new Date().toISOString().split('T')[0]

      const { data, error } = await this.db.supabase.from('call_leads').update(updates).in('id', leadIds).select()
      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Bulk update status failed:', error)
      throw error
    }
  }

  async bulkDeleteLeads(leadIds, softDelete = true) {
    try {
      if (softDelete) {
        const { data, error } = await this.db.supabase.from('call_leads').update({ deleted_at: new Date().toISOString() }).in('id', leadIds).select()
        if (error) throw error
        return data
      } else {
        const { error } = await this.db.supabase.from('call_leads').delete().in('id', leadIds)
        if (error) throw error
        return true
      }
    } catch (error) {
      console.error('❌ Bulk delete failed:', error)
      throw error
    }
  }

  subscribeToLeadUpdates(coachId, callback) {
    return this.db.supabase
      .channel('lead-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_leads' }, callback)
      .subscribe()
  }

  // ============================================================================
  // OUTREACH CAMPAIGNS
  // ============================================================================

  async createCampaign(campaignData, coachId) {
    try {
      const { data, error } = await this.db.supabase
        .from('outreach_campaigns')
        .insert({
          coach_id: coachId, platform: campaignData.platform,
          message_text: campaignData.messageText, purpose: campaignData.purpose,
          total_sent: campaignData.totalSent || 0,
          campaign_date: campaignData.date || new Date().toISOString().split('T')[0]
        })
        .select().single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Create campaign failed:', error)
      throw error
    }
  }

  async getCampaigns(coachId, limit = 50) {
    try {
      // Team-breed: campagnes van je teamgenoten mag je ook draaien.
      const coachIds = await teamCoachIds(this.db.supabase, coachId)
      const { data, error } = await this.db.supabase
        .from('outreach_campaigns')
        .select('*, metrics:outreach_metrics(*)')
        .in('coach_id', coachIds)
        .order('campaign_date', { ascending: false })
        .limit(limit)

      if (error) throw error
      const campaigns = data || []

      // Automatische cijfers per campagne: hoeveel leads zijn eraan gekoppeld
      // (outreach_campaign_id) en hoeveel daarvan reageerden (first_reply_at).
      // Head-count queries → geen 1000-rijen-cap. Dit is de LIVE campagne-data.
      await Promise.all(campaigns.map(async (c) => {
        try {
          const base = () => this.db.supabase
            .from('call_leads').select('id', { count: 'exact', head: true })
            .eq('outreach_campaign_id', c.id).is('deleted_at', null)
          const [{ count: leads }, { count: replied }] = await Promise.all([
            base(),
            base().not('first_reply_at', 'is', null),
          ])
          c.auto_leads = leads || 0
          c.auto_replied = replied || 0
          c.auto_rate = leads > 0 ? Math.round((replied / leads) * 1000) / 10 : 0
        } catch { c.auto_leads = 0; c.auto_replied = 0; c.auto_rate = 0 }
      }))

      return campaigns
    } catch (error) {
      console.error('❌ Get campaigns failed:', error)
      return []
    }
  }

  async updateCampaign(campaignId, updates) {
    try {
      const { data, error } = await this.db.supabase
        .from('outreach_campaigns')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', campaignId)
        .select().single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Update campaign failed:', error)
      throw error
    }
  }

  async deleteCampaign(campaignId) {
    try {
      await this.db.supabase.from('outreach_metrics').delete().eq('campaign_id', campaignId)
      const { error } = await this.db.supabase.from('outreach_campaigns').delete().eq('id', campaignId)
      if (error) throw error
      return true
    } catch (error) {
      console.error('❌ Delete campaign failed:', error)
      throw error
    }
  }

  async addMetric(campaignId, metricName, metricColor, position = 0) {
    try {
      const { data, error } = await this.db.supabase
        .from('outreach_metrics')
        .insert({ campaign_id: campaignId, metric_name: metricName, metric_color: metricColor || '#10b981', metric_value: 0, position })
        .select().single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Add metric failed:', error)
      throw error
    }
  }

  async updateMetricValue(metricId, newValue) {
    try {
      const { data, error } = await this.db.supabase
        .from('outreach_metrics')
        .update({ metric_value: newValue, updated_at: new Date().toISOString() })
        .eq('id', metricId)
        .select().single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Update metric failed:', error)
      throw error
    }
  }

  async incrementMetric(metricId) {
    try {
      const { data: current } = await this.db.supabase.from('outreach_metrics').select('metric_value').eq('id', metricId).single()
      return await this.updateMetricValue(metricId, (current?.metric_value || 0) + 1)
    } catch (error) {
      console.error('❌ Increment metric failed:', error)
      throw error
    }
  }

  async decrementMetric(metricId) {
    try {
      const { data: current } = await this.db.supabase.from('outreach_metrics').select('metric_value').eq('id', metricId).single()
      return await this.updateMetricValue(metricId, Math.max(0, (current?.metric_value || 0) - 1))
    } catch (error) {
      console.error('❌ Decrement metric failed:', error)
      throw error
    }
  }

  async deleteMetric(metricId) {
    try {
      const { error } = await this.db.supabase.from('outreach_metrics').delete().eq('id', metricId)
      if (error) throw error
      return true
    } catch (error) {
      console.error('❌ Delete metric failed:', error)
      throw error
    }
  }

  async getCampaignStats(coachId, dateRange = 30) {
    try {
      const cutoffDate = new Date()
      cutoffDate.setDate(cutoffDate.getDate() - dateRange)

      const coachIds = await teamCoachIds(this.db.supabase, coachId)
      const { data: campaigns, error } = await this.db.supabase
        .from('outreach_campaigns')
        .select('*, metrics:outreach_metrics(*)')
        .in('coach_id', coachIds)
        .gte('campaign_date', cutoffDate.toISOString().split('T')[0])

      if (error) throw error

      const stats = { total_campaigns: campaigns?.length || 0, total_sent: 0, total_responses: 0, platforms: {}, conversion_rate: 0 }
      campaigns?.forEach(campaign => {
        stats.total_sent += campaign.total_sent || 0
        const platform = campaign.platform || 'unknown'
        stats.platforms[platform] = (stats.platforms[platform] || 0) + 1
        campaign.metrics?.forEach(metric => { stats.total_responses += metric.metric_value || 0 })
      })

      if (stats.total_sent > 0) stats.conversion_rate = ((stats.total_responses / stats.total_sent) * 100).toFixed(2)

      return stats
    } catch (error) {
      console.error('❌ Get campaign stats failed:', error)
      return { total_campaigns: 0, total_sent: 0, total_responses: 0, platforms: {}, conversion_rate: 0 }
    }
  }

  // ============================================================================
  // LEAD NOTES
  // ============================================================================

  async addLeadNote(leadId, noteData, coachId) {
    try {
      const { data: note, error: noteError } = await this.db.supabase
        .from('lead_notes')
        .insert({
          lead_id: leadId,
          content: noteData.content || noteData.text || noteData.note || '',
          note_type: noteData.type || 'general',
          coach_id: coachId,
          created_at: new Date().toISOString()
        })
        .select().single()
      
      if (noteError) throw noteError
      
      await this.db.supabase.from('call_leads').update({ last_touched: new Date().toISOString() }).eq('id', leadId)
      
      const restoreResult = await this.restoreFromStaleIfNeeded(leadId, coachId)
      
      return { note, restored: restoreResult.restored, restoredTo: restoreResult.restoredTo || null }
    } catch (error) {
      console.error('❌ Add lead note failed:', error)
      throw error
    }
  }

  async restoreFromStaleIfNeeded(leadId, coachId) {
    try {
      const { data: sectionItem } = await this.db.supabase
        .from('lead_section_items')
        .select(`id, section_id, previous_section_id, previous_section_title, previous_section_color, lead_sections!inner(id, title, color)`)
        .eq('lead_id', leadId)
        .single()
      
      if (!sectionItem) return { restored: false }
      
      const currentSectionTitle = sectionItem.lead_sections?.title || ''
      const isInStale = this.isStaleSectionByTitle(currentSectionTitle)
      
      if (!isInStale) return { restored: false }
      if (!sectionItem.previous_section_id) return { restored: false }
      
      const [{ data: previousSection }, { data: lead }] = await Promise.all([
        this.db.supabase
          .from('lead_sections')
          .select('id, title, color')
          .eq('id', sectionItem.previous_section_id)
          .single(),
        this.db.supabase
          .from('call_leads')
          .select('first_name, last_name')
          .eq('id', leadId)
          .single()
      ])

      if (!previousSection) return { restored: false }

      const leadName = `${lead?.first_name || ''} ${lead?.last_name || ''}`.trim() || 'Unknown'

      await Promise.all([
        this.db.supabase.from('lead_section_items').update({
          section_id: sectionItem.previous_section_id,
          previous_section_id: null, previous_section_title: null,
          previous_section_color: null, moved_to_stale_at: null, position: 0
        }).eq('id', sectionItem.id),
        this.db.supabase.from('lead_movements').insert({
          lead_id: leadId, from_section_id: sectionItem.section_id,
          to_section_id: sectionItem.previous_section_id,
          coach_id: coachId, moved_at: new Date().toISOString(),
          lead_name: leadName, outcome_type: 'restored_from_stale'
        })
      ])

      return {
        restored: true,
        restoredTo: { id: previousSection.id, title: previousSection.title, color: previousSection.color },
        restoredFrom: currentSectionTitle
      }
    } catch (error) {
      console.error('❌ Restore from stale failed:', error)
      return { restored: false, error: error.message }
    }
  }

  async getLeadNotes(leadId) {
    try {
      const { data, error } = await this.db.supabase
        .from('lead_notes').select('*').eq('lead_id', leadId)
        .is('deleted_at', null).order('created_at', { ascending: false })
      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get lead notes failed:', error)
      return []
    }
  }

  async updateLeadNote(noteId, updates) {
    try {
      const { data, error } = await this.db.supabase
        .from('lead_notes').update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', noteId).select().single()
      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Update lead note failed:', error)
      throw error
    }
  }

  async deleteLeadNote(noteId) {
    try {
      const { error } = await this.db.supabase
        .from('lead_notes').update({ deleted_at: new Date().toISOString() }).eq('id', noteId)
      if (error) throw error
      return true
    } catch (error) {
      console.error('❌ Delete lead note failed:', error)
      throw error
    }
  }
}

export default LeadManagementService
