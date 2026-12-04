// src/modules/client-checkin/CheckinService.js
import { krijgtCheckin, TRAJECT_KOLOMMEN } from './trajectStatus'
import { lokaleDatum } from '../../utils/tijd'
// UPDATED: Support voor section_details JSONB
// Features: Per-sectie struggles, afspraken, coach notes

export default class CheckinService {
  constructor(db) {
    // db is DatabaseService, we need db.supabase for queries
    this.db = db
    this.supabase = db.supabase
  }

  // ==========================================
  // CLIENT METHODS
  // ==========================================

  async getClientCheckins(clientId, limit = 10) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select('*')
        .eq('client_id', clientId)
        .order('checkin_date', { ascending: false })
        .limit(limit)

      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get client check-ins failed:', error)
      return []
    }
  }

  // De laatste check-in van deze klant die met versie 4 is ingevuld. Nodig om
  // de doelen van vorige week terug te kunnen tonen: alleen vanaf versie 4
  // staan die er, dus filteren op versie in plaats van gewoon de laatste
  // pakken (die kan van het oude formulier zijn en heeft dan geen doelen).
  async getLaatsteMetDoelen(clientId) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select('id, checkin_date, doelen_komende_week, volgende_week_beter')
        .eq('client_id', clientId)
        .eq('formulier_versie', 4)
        .not('doelen_komende_week', 'is', null)
        .order('checkin_date', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data || null
    } catch (error) {
      console.warn('Vorige doelen ophalen mislukt:', error?.message)
      return null
    }
  }

  async getLatestCheckin(clientId) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select('*')
        .eq('client_id', clientId)
        .order('checkin_date', { ascending: false })
        .limit(1)
        .single()

      if (error) {
        if (error.code === 'PGRST116') return null
        throw error
      }
      return data
    } catch (error) {
      console.error('❌ Get latest check-in failed:', error)
      return null
    }
  }

  // Returns true if the client has submitted/reviewed a check-in since the
  // most recent Friday (inclusive). On Friday itself "lastFriday" === today,
  // so this returns true only after they fill in today's check-in.
  async hasCheckinSinceLastFriday(clientId) {
    try {
      const now = new Date()
      const day = now.getDay() // 0=Sun..6=Sat
      const daysSinceFriday = (day - 5 + 7) % 7
      const lastFriday = new Date(now)
      lastFriday.setDate(now.getDate() - daysSinceFriday)
      lastFriday.setHours(0, 0, 0, 0)
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select('id')
        .eq('client_id', clientId)
        .gte('checkin_date', lokaleDatum(lastFriday))
        .in('status', ['submitted', 'reviewed'])
        .limit(1)
      if (error) throw error
      return Array.isArray(data) && data.length > 0
    } catch (error) {
      console.error('❌ hasCheckinSinceLastFriday failed:', error)
      return false
    }
  }

  // Is de klant toe aan de vragen over de coaching zelf?
  //
  // Op de kalender, niet op het aantal check-ins: "elke 4 weken" hoort vier
  // weken te zijn, ook als iemand er een paar heeft overgeslagen.
  //
  // Geteld vanaf de laatste keer dat de vraag gesteld is, en anders vanaf de
  // start van het traject. Daardoor haalt hij zichzelf in: wie in week 4 geen
  // check-in invulde krijgt de vraag bij de eerstvolgende, in plaats van pas
  // in week 8.
  async coachingVraagAanDeBeurt(clientId, coachingStartDate = null) {
    const INTERVAL_DAGEN = 28
    try {
      // Gesteld, niet beantwoord: als de vraag verscheen maar leeg bleef staat
      // er een lege tekst in plaats van null. Zou dat op null blijven, dan
      // kwam de vraag de week erna gewoon terug.
      const { data: laatste, error } = await this.supabase
        .from('client_checkins')
        .select('checkin_date')
        .eq('client_id', clientId)
        .not('coaching_fijnste', 'is', null)
        .in('status', ['submitted', 'reviewed'])
        .order('checkin_date', { ascending: false })
        .limit(1)
      if (error) throw error

      let vanaf = laatste?.[0]?.checkin_date || coachingStartDate || null

      if (!vanaf) {
        // Geen startdatum bekend (staat niet bij elke klant ingevuld): dan de
        // eerste check-in als begin van het traject nemen.
        const { data: eerste } = await this.supabase
          .from('client_checkins')
          .select('checkin_date')
          .eq('client_id', clientId)
          .in('status', ['submitted', 'reviewed'])
          .order('checkin_date', { ascending: true })
          .limit(1)
        vanaf = eerste?.[0]?.checkin_date || null
      }

      // Allereerste check-in en geen startdatum: dan is er nog niets om over
      // te oordelen. Volgende keer weer kijken.
      if (!vanaf) return false

      // Op middernacht lokaal rekenen; met een tijdstip erin verspringt het
      // aantal dagen halverwege de dag.
      const start = new Date(`${String(vanaf).slice(0, 10)}T00:00:00`)
      const nu = new Date(); nu.setHours(0, 0, 0, 0)
      return Math.round((nu - start) / 86400000) >= INTERVAL_DAGEN
    } catch (error) {
      // Bij twijfel niet vragen: een check-in die opent zonder de extra vragen
      // is beter dan een check-in die helemaal niet opent.
      console.error('❌ coachingVraagAanDeBeurt failed:', error)
      return false
    }
  }

  async hasCheckinThisWeek(clientId) {
    try {
      const now = new Date()
      const dayOfWeek = now.getDay()
      const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1
      const weekStart = new Date(now)
      weekStart.setDate(now.getDate() - daysToMonday)
      weekStart.setHours(0, 0, 0, 0)

      const { data, error } = await this.supabase
        .from('client_checkins')
        .select('id, checkin_date, status')
        .eq('client_id', clientId)
        .gte('checkin_date', lokaleDatum(weekStart))
        .in('status', ['submitted', 'reviewed'])

      if (error) throw error
      return data && data.length > 0
    } catch (error) {
      console.error('❌ Has check-in this week check failed:', error)
      return false
    }
  }

  // ==========================================
  // CREATE / UPDATE METHODS
  // ==========================================

  /**
   * Create new check-in with section_details JSONB
   */
  async createCheckin(checkinData) {
    try {
      // Extract section_details if present
      const { section_details, ...baseData } = checkinData
      
      const insertData = {
        ...baseData,
        checkin_date: lokaleDatum(),
        status: checkinData.status || 'submitted',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
      
      // Add section_details as JSONB if present
      if (section_details) {
        insertData.section_details = section_details
      }

      const { data, error } = await this.supabase
        .from('client_checkins')
        .insert([insertData])
        .select()
        .single()

      if (error) throw error
      console.log('✅ Check-in created:', data.id)

      // De coach-melding "Check-in ingevuld" wordt server-side aangemaakt door
      // de DB-trigger trg_notify_coach_on_checkin op client_checkins (bij élke
      // overgang naar status='submitted'). Betrouwbaarder dan een client-side
      // insert die van het codepad/de build afhing — daarom hier niet meer.

      return data
    } catch (error) {
      console.error('❌ Create check-in failed:', error)
      throw error
    }
  }

  /**
   * Update existing check-in
   */
  async updateCheckin(checkinId, updates) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .update({
          ...updates,
          updated_at: new Date().toISOString()
        })
        .eq('id', checkinId)
        .select()
        .single()

      if (error) throw error
      console.log('✅ Check-in updated:', data.id)
      return data
    } catch (error) {
      console.error('❌ Update check-in failed:', error)
      throw error
    }
  }

  /**
   * Save as draft
   */
  async saveDraft(clientId, draftData) {
    try {
      const existing = await this.getLatestCheckin(clientId)
      
      if (existing && existing.status === 'draft') {
        return await this.updateCheckin(existing.id, {
          ...draftData,
          status: 'draft'
        })
      } else {
        return await this.createCheckin({
          client_id: clientId,
          ...draftData,
          status: 'draft'
        })
      }
    } catch (error) {
      console.error('❌ Save draft failed:', error)
      throw error
    }
  }

  // ==========================================
  // COACH METHODS
  // ==========================================

  /**
   * Get all check-ins for coach
   */
  // De coach heeft de check-ins van deze klant ingezien.
  //
  // Zet alleen coach_gezien_at, niet status. Ingezien is niet afgehandeld: het
  // bolletje op de klantkaart mag weg, maar de check-in blijft in je lijst
  // staan tot je hem echt behandelt.
  async markeerGezien(clientId) {
    if (!clientId) return { aantal: 0 }
    const { data, error } = await this.supabase
      .from('client_checkins')
      .update({ coach_gezien_at: new Date().toISOString() })
      .eq('client_id', clientId)
      .eq('status', 'submitted')
      .is('coach_gezien_at', null)
      .select('id')
    if (error) { console.warn('check-in als gezien markeren mislukt:', error.message); return { aantal: 0 } }
    return { aantal: (data || []).length }
  }

  async getCoachCheckins(coachId, filters = {}) {
    try {
      let query = this.supabase
        .from('client_checkins')
        .select(`
          *,
          clients:client_id(first_name, last_name, email)
        `)
        .eq('coach_id', coachId)
        .order('checkin_date', { ascending: false })

      if (filters.status) {
        query = query.eq('status', filters.status)
      }

      if (filters.clientId) {
        query = query.eq('client_id', filters.clientId)
      }

      if (filters.startDate) {
        query = query.gte('checkin_date', filters.startDate)
      }

      if (filters.endDate) {
        query = query.lte('checkin_date', filters.endDate)
      }

      const { data, error } = await query

      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get coach check-ins failed:', error)
      return []
    }
  }

  /**
   * Get pending check-ins
   */
  async getPendingCheckins(coachId) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select(`
          *,
          clients:client_id(first_name, last_name)
        `)
        .eq('coach_id', coachId)
        .eq('status', 'submitted')
        .order('checkin_date', { ascending: false })

      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get pending check-ins failed:', error)
      return []
    }
  }

  /**
   * Get clients without check-in this week
   */
  async getClientsWithoutCheckinThisWeek(coachId) {
    try {
      const { data: alleClients, error: clientsError } = await this.supabase
        .from('clients')
        .select(`id, first_name, last_name, email, ${TRAJECT_KOLOMMEN}`)
        .eq('coach_id', coachId)

      if (clientsError) throw clientsError
      if (!alleClients || alleClients.length === 0) return []

      // Alleen wie echt loopt. Zonder deze zeef stonden hier ook de mensen
      // van wie het account wel bestaat maar het traject nog niet begonnen
      // is — die kunnen per definitie niet te laat zijn.
      const clients = alleClients.filter(krijgtCheckin)
      if (clients.length === 0) return []

      // Parallelliseer: 1 query per client tegelijk i.p.v. sequentieel
      const hasCheckinFlags = await Promise.all(
        clients.map(client => this.hasCheckinSinceLastFriday(client.id))
      )

      return clients.filter((_, i) => !hasCheckinFlags[i])
    } catch (error) {
      console.error('❌ Get clients without check-in failed:', error)
      return []
    }
  }

  /**
   * Mark check-in as reviewed
   */
  async markAsReviewed(checkinId, coachNotes = null) {
    try {
      const updates = {
        status: 'reviewed',
        reviewed_at: new Date().toISOString()
      }

      if (coachNotes) {
        updates.coach_notes = coachNotes
      }

      return await this.updateCheckin(checkinId, updates)
    } catch (error) {
      console.error('❌ Mark as reviewed failed:', error)
      throw error
    }
  }

  // ==========================================
  // STATS & ANALYTICS
  // ==========================================

  /**
   * Get client stats
   */
  async getClientStats(clientId) {
    try {
      const checkins = await this.getClientCheckins(clientId, 100)

      if (!checkins || checkins.length === 0) {
        return {
          total: 0,
          avgVoeding: 0,
          avgWeekend: 0,
          avgSlaap: 0,
          avgTraining: 0,
          avgEnergie: 0,
          avgMotivatie: 0,
          avgOverall: 0,
          trend: 'neutral'
        }
      }

      // Per onderdeel apart tellen hoeveel check-ins er een score voor
      // hadden. Delen door het totaal aantal check-ins trok de gemiddelden
      // omlaag zodra een onderdeel ontbrak — en bij het formulier vanaf
      // sep 2026 ontbreken voeding, weekend, slaap, training en motivatie
      // allemaal.
      const totals = { voeding: 0, weekend: 0, slaap: 0, training: 0, energie: 0, motivatie: 0 }
      const tellers = { voeding: 0, weekend: 0, slaap: 0, training: 0, energie: 0, motivatie: 0 }
      const velden = { voeding: 'voeding_score', weekend: 'weekend_score', slaap: 'slaap_score',
                       training: 'training_score', energie: 'energie_score', motivatie: 'motivatie_score' }
      for (const c of checkins) {
        for (const [k, veld] of Object.entries(velden)) {
          const n = Number(c[veld])
          if (Number.isFinite(n) && n > 0) { totals[k] += n; tellers[k]++ }
        }
      }
      const gem = (k) => (tellers[k] ? (totals[k] / tellers[k]).toFixed(1) : '0.0')

      const count = checkins.length

      const stats = {
        total: count,
        avgVoeding: gem('voeding'),
        avgWeekend: gem('weekend'),
        avgSlaap: gem('slaap'),
        avgTraining: gem('training'),
        avgEnergie: gem('energie'),
        avgMotivatie: gem('motivatie'),
        avgOverall: this.calculateAverage(checkins).toFixed(1)
      }

      // Calculate trend
      if (count >= 6) {
        const recent3 = checkins.slice(0, 3)
        const previous3 = checkins.slice(3, 6)

        const recentAvg = this.calculateAverage(recent3)
        const previousAvg = this.calculateAverage(previous3)

        if (recentAvg > previousAvg + 0.5) {
          stats.trend = 'up'
        } else if (recentAvg < previousAvg - 0.5) {
          stats.trend = 'down'
        } else {
          stats.trend = 'neutral'
        }
      } else {
        stats.trend = 'neutral'
      }

      return stats
    } catch (error) {
      console.error('❌ Get client stats failed:', error)
      return { total: 0, trend: 'neutral' }
    }
  }

  // ==========================================
  // HELPER METHODS
  // ==========================================

  calculateAverage(checkins) {
    if (!checkins || checkins.length === 0) return 0

    // Som en teller over alleen de ingevulde scores — zie de opmerking bij
    // calculateOverallScore. Deelde eerder door checkins × 6.
    let som = 0, aantal = 0
    for (const c of checkins) {
      for (const v of [c.voeding_score, c.weekend_score, c.slaap_score,
                       c.training_score, c.energie_score, c.motivatie_score]) {
        const n = Number(v)
        if (Number.isFinite(n) && n > 0) { som += n; aantal++ }
      }
    }
    return aantal ? som / aantal : 0
  }

  calculateOverallScore(checkin) {
    if (!checkin) return 0

    // Delen door het AANTAL INGEVULDE scores, niet hard door zes. Het
    // formulier vanaf sep 2026 heeft er nog maar één (energie); door zes
    // delen maakte daar 7 tot 1.2 van — een prima week las als een ramp.
    // Ook oude check-ins met een overgeslagen score worden nu niet meer
    // omlaag getrokken.
    const scores = [
      checkin.voeding_score,
      checkin.weekend_score,
      checkin.slaap_score,
      checkin.training_score,
      checkin.energie_score,
      checkin.motivatie_score,
    ].map(Number).filter(n => Number.isFinite(n) && n > 0)

    if (scores.length === 0) return 0
    return (scores.reduce((sum, n) => sum + n, 0) / scores.length).toFixed(1)
  }

  getWeekStart() {
    const now = new Date()
    const dayOfWeek = now.getDay()
    const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1
    const weekStart = new Date(now)
    weekStart.setDate(now.getDate() - daysToMonday)
    weekStart.setHours(0, 0, 0, 0)
    return weekStart
  }

  // ==========================================
  // EXPORT METHODS
  // ==========================================

  async getCheckinForPDF(checkinId) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select(`
          *,
          clients:client_id(first_name, last_name)
        `)
        .eq('id', checkinId)
        .single()

      if (error) throw error
      return data
    } catch (error) {
      console.error('❌ Get check-in for PDF failed:', error)
      return null
    }
  }

  async getCheckinsForReport(clientId, startDate, endDate) {
    try {
      const { data, error } = await this.supabase
        .from('client_checkins')
        .select('*')
        .eq('client_id', clientId)
        .gte('checkin_date', startDate)
        .lte('checkin_date', endDate)
        .order('checkin_date', { ascending: true })

      if (error) throw error
      return data || []
    } catch (error) {
      console.error('❌ Get check-ins for report failed:', error)
      return []
    }
  }

  /**
   * Get all coach notes from check-ins
   */
  async getCoachNotesReport(coachId, clientId = null) {
    try {
      let query = this.supabase
        .from('client_checkins')
        .select(`
          id,
          checkin_date,
          section_details,
          coach_notes,
          clients:client_id(first_name, last_name)
        `)
        .eq('coach_id', coachId)
        .order('checkin_date', { ascending: false })

      if (clientId) {
        query = query.eq('client_id', clientId)
      }

      const { data, error } = await query

      if (error) throw error

      // Extract coach notes from section_details
      return (data || []).map(checkin => {
        const sectionNotes = {}
        const details = checkin.section_details || {}

        Object.keys(details).forEach(section => {
          if (details[section]?.coach_notes) {
            sectionNotes[section] = details[section].coach_notes
          }
        })

        return {
          id: checkin.id,
          date: checkin.checkin_date,
          clientName: `${checkin.clients?.first_name || ''} ${checkin.clients?.last_name || ''}`.trim(),
          generalNotes: checkin.coach_notes,
          sectionNotes
        }
      })
    } catch (error) {
      console.error('❌ Get coach notes report failed:', error)
      return []
    }
  }
}
