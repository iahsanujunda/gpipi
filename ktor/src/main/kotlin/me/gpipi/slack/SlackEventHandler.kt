package me.gpipi.slack

import kotlinx.coroutines.CancellationException
import me.gpipi.config.dbQuery
import me.gpipi.household.HouseholdMemberRepository
import me.gpipi.inbound.InboundRepository
import org.jetbrains.exposed.v1.jdbc.Database
import org.slf4j.LoggerFactory

private val slackEventLog = LoggerFactory.getLogger(SlackEventHandler::class.java)

class SlackEventHandler(
    private val db: Database,
    private val inboundRepo: InboundRepository,
    private val members: HouseholdMemberRepository,
    private val commands: List<SlackCommand>,
    private val default: SlackCommand,
) {
    suspend fun handle(payload: SlackEnvelope) {
        val mention = SlackMessage.from(payload) ?: return
        // Only household members use the bot. Anyone else in a shared channel (a guest or a
        // Slack Connect partner) is ignored: not stored, not answered, and given no login link.
        val member = dbQuery(db) { members.find(mention.userId) } ?: run {
            // Logged with the ID so "the bot ignored me" can be answered by adding that row.
            slackEventLog.info(
                "Ignored a Slack mention from {}: not a household member. Add a household_member row for this Slack user ID to let them use the bot.",
                mention.userId,
            )
            return
        }
        val msg = mention.copy(senderName = member.displayName)

        val msgId = dbQuery(db) {
            inboundRepo.captureOrSkip(
                eventId = msg.eventId,
                userId = msg.userId,
                channelId = msg.channelId,
                text = msg.text,
                slackTs = msg.ts,
            )
        } ?: return

        val command = commands.firstOrNull { it.matches(msg.body) }
        if (command == null) {
            default.handle(msg, msgId)
            return
        }

        val outcome = try {
            command.handle(msg, msgId)
        } catch (ex: CancellationException) {
            throw ex
        } catch (ex: Exception) {
            slackEventLog.error("Slack command ${command::class.simpleName} failed unexpectedly", ex)
            SlackCommandOutcome.Failed(ex.commandFailureReason())
        }

        dbQuery(db) {
            when (outcome) {
                SlackCommandOutcome.Completed -> inboundRepo.markCommand(msgId)
                is SlackCommandOutcome.Failed -> inboundRepo.markCommandFailed(msgId, outcome.reason)
                SlackCommandOutcome.Pending -> inboundRepo.markCommandFailed(
                    msgId,
                    "Deterministic command returned a pending outcome.",
                )
            }
        }
    }
}
