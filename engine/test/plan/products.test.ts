// Contracts written by hand for three kinds of product. They guard the rules
// against refusing ordinary, good wording. They are not model output.
import { expect, test } from "bun:test"
import type { Assertion } from "../../src/contract"
import { faultLine, lintContract } from "../../src/plan/contract"

type Row = [id: string, title: string, behaviour: string]
const contract = (surface: Assertion["surface"], requires: Assertion["requires"], rows: Row[]): Assertion[] => rows.map(([id, title, behaviour]) => ({ id, title, behaviour, surface, requires }))

const shopping = contract("web", ["screenshot"], [
  ["VAL-LIST-001", "The list is empty at the first visit", "Opening the page for the first time shows the text \"Your list is empty\", a field for a name, a field for an amount and an Add button."],
  ["VAL-LIST-002", "Your items are still there when you come back", "With milk and bread on the list and milk ticked, loading the page again shows both items, with milk still ticked."],
  ["VAL-ADD-001", "You can add an item with an amount", "Typing \"Milk\" as name and \"2 litres\" as amount and pressing Add shows a new row at the bottom with both texts, and both fields are empty again."],
  ["VAL-ADD-002", "You can add an item without an amount", "Typing only the name \"Bread\" and pressing Add shows a row with \"Bread\" and no amount."],
  ["VAL-ADD-003", "An item without a name is not added", "Pressing Add with an empty name, or with only spaces, adds no row and shows \"Give the item a name\" next to the name field."],
  ["VAL-ADD-004", "The same item can stand on the list twice", "Adding \"Milk\" while a row with \"Milk\" exists shows two separate rows, and ticking one leaves the other unticked."],
  ["VAL-TICK-001", "You can tick an item and take the tick away", "Pressing the box in front of \"Milk\" strikes the name through; pressing it again removes the line."],
  ["VAL-CLEAR-001", "You can clear everything that is ticked at once", "With two of three items ticked, pressing \"Clear ticked\" leaves only the third row."],
  ["VAL-CLEAR-002", "Nothing happens to the list when nothing is ticked", "While no item is ticked the \"Clear ticked\" button is greyed out and pressing it changes nothing."],
  ["VAL-DEL-001", "You can remove a single item", "Pressing the cross on the row of \"Bread\" takes that row away at once and leaves the other rows in the same order."],
  ["VAL-SAFE-001", "What you type is shown exactly as you typed it", "Adding an item named \"<b>Eggs</b>\" shows exactly those characters in the row, not bold text."],
  ["VAL-PHONE-001", "Everything can be used on a phone", "On a screen 375 pixels wide all fields and buttons are visible without scrolling sideways, and every button is at least 44 pixels high."],
])

const logs = contract("cli", ["command"], [
  ["VAL-COUNT-001", "You see how many lines each level has", "Running logsum on a file with 3 INFO, 1 WARN and 2 ERROR lines prints DEBUG 0, INFO 3, WARN 1 and ERROR 2, and ends with exit code 0."],
  ["VAL-COUNT-002", "Several files are added up", "Running logsum a.log b.log, each with one ERROR line, prints ERROR 2."],
  ["VAL-COUNT-003", "It also reads what another program sends it", "Piping the lines of app.log into logsum without a file name prints the same output as logsum app.log."],
  ["VAL-TOP-001", "You see the five errors that happen most", "With seven different error messages seen 7, 6, 5, 4, 3, 2 and 1 times, the first five are printed with their counts, highest first, and the last two are not."],
  ["VAL-TOP-002", "Errors that happen equally often keep a fixed order", "Two error messages that each occur twice are printed in alphabetical order, also when the lines in the file are swapped."],
  ["VAL-TIME-001", "You can count only the lines between two times", "With lines at 10:00, 11:00 and 12:00, --since 2026-01-01T11:00:00Z prints a total of 2 and adding --until 2026-01-01T11:00:00Z prints a total of 1."],
  ["VAL-TIME-002", "A time it cannot read is refused with an example", "Running logsum --since yesterday app.log prints a message on standard error that names \"yesterday\" and gives an example of a valid time, prints nothing else, and ends with exit code 2."],
  ["VAL-JSON-001", "Other programs can read the same numbers", "With --json the output is one JSON object with levels, top_errors and unreadable, and holds the same numbers as the text output."],
  ["VAL-BAD-001", "Lines it cannot read are counted as well", "A file with 2 readable lines and the line \"hello\" prints the counts of the 2 lines and \"1 line could not be read\", and ends with exit code 0."],
  ["VAL-BAD-002", "A file that is not there is named", "Running logsum none.log prints \"none.log: no such file\" on standard error and ends with exit code 1."],
])

const bookings = contract("http", ["http"], [
  ["VAL-ROOM-001", "You can add a room", "POST /rooms with name \"Oak\" and seats 6 answers 201 with an id, and GET /rooms then lists Oak with 6 seats."],
  ["VAL-ROOM-002", "A room without seats is not added", "POST /rooms with seats 0, with seats -1 and without seats each answer 400 with a message that names seats, and GET /rooms stays the same."],
  ["VAL-BOOK-001", "Your colleagues can book a room", "POST /rooms/{id}/bookings from 09:00 to 10:00 for 4 people answers 201 and returns the title, start, end and people that were sent, with a booking id."],
  ["VAL-BOOK-002", "A room cannot be booked twice for the same time", "With a booking from 09:00 to 10:00, a second one for the same room from 09:59 to 11:00 answers 409 and names the start and end of the first."],
  ["VAL-BOOK-003", "One booking can begin when another ends", "With a booking from 09:00 to 10:00, bookings from 08:00 to 09:00 and from 10:00 to 11:00 for the same room both answer 201."],
  ["VAL-BOOK-004", "A room cannot be booked for too many people", "Booking a room with 6 seats for 7 people answers 422 with a message that holds both numbers; for 6 people it answers 201."],
  ["VAL-BOOK-005", "Only one of two people who book at once gets the room", "Of twenty requests sent together for the same room and time, one answers 201 and nineteen answer 409."],
  ["VAL-BOOK-006", "A booking cannot end before it starts", "A booking from 10:00 to 09:00, and one from 10:00 to 10:00, answer 400 with a message that names the end time."],
  ["VAL-CANCEL-001", "Cancelling a booking makes the time free again", "DELETE on a booking answers 204, and the same room and time can then be booked again with 201."],
  ["VAL-DAY-001", "You see all bookings of one day in order", "GET /rooms/{id}/bookings?date=2026-03-02 lists the two bookings of that day by start time and leaves out one of 3 March."],
  ["VAL-FREE-001", "Your colleagues see which rooms are free", "With Oak booked from 09:00 to 10:00 and Elm free, asking for free rooms from 09:30 to 09:45 lists only Elm, and from 10:00 to 11:00 lists both."],
  ["VAL-KEEP-001", "Rooms and bookings stay after a restart", "After stopping and starting the service, GET /rooms and the bookings of each room give the same answers as before."],
  ["VAL-ERR-001", "A room that does not exist is not found", "Asking for the bookings of a room id that does not exist answers 404 with a message in JSON."],
])

test.each([["a web page", shopping, ["web", "http", "cli"]], ["a command", logs, ["cli"]], ["an HTTP service", bookings, ["web", "http", "cli"]]] as const)("good wording for %s passes every rule", (_name, assertions, surfaces) => {
  expect(lintContract([...assertions], [...surfaces], "").map(faultLine)).toEqual([])
})
