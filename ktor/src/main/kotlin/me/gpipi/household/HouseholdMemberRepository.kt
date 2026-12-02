package me.gpipi.household

import me.gpipi.generated.db.base.public1.HouseholdMember
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.select

/** A Slack user allowed to use the bot, and the name the expense model sees as the sender. */
data class HouseholdMemberRow(val slackUserId: String, val displayName: String)

/**
 * Who may use the bot (migration V23). Rows are managed by hand in the SQL editor, never from
 * Slack or the web app, so this only reads.
 */
class HouseholdMemberRepository {
    fun find(slackUserId: String): HouseholdMemberRow? =
        HouseholdMember
            .select(HouseholdMember.slackUserId, HouseholdMember.displayName)
            .where { HouseholdMember.slackUserId eq slackUserId }
            .map { HouseholdMemberRow(it[HouseholdMember.slackUserId], it[HouseholdMember.displayName]) }
            .singleOrNull()
}
