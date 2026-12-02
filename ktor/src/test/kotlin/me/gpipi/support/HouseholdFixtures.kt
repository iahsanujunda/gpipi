package me.gpipi.support

import me.gpipi.generated.db.base.public1.HouseholdMember
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.transactions.transaction

/** Lets a Slack user use the bot, as an operator would by adding a household_member row. */
fun insertHouseholdMember(slackUserId: String = "U1", displayName: String = "Mira") {
    transaction(TestPostgres.database) {
        HouseholdMember.insert {
            it[HouseholdMember.slackUserId] = slackUserId
            it[HouseholdMember.displayName] = displayName
        }
    }
}
