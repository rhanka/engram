import { describe, expect, it, vi } from "vitest";
import { BPMN_V2 } from "../src/bpmn-profile/bundle.js";
import { lowerToSemanticXml } from "../src/bpmn-profile/lower.js";
import {
  BpmnLoweringError,
  createLowerTables,
  escapeXmlAttr,
  escapeXmlText,
  formatXmlScalar,
  getLowerTables,
  lowerFirst,
  resolveChildTag,
  type LowerTablesInputs,
  type LoweringDiagnostic,
  type LoweringErrorCode,
} from "../src/bpmn-profile/lower-tables.js";
import { getTreeIndex } from "../src/bpmn-profile/tree-index.js";
import type { TreeFinding } from "../src/bpmn-profile/tree-types.js";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";

it("refuses an unknown BPMN profile when selecting lowering tables", () => {
  expect(() => getLowerTables({ profileId: "bpmn@0.3.1" as never })).toThrow(/INVALID_PROFILE_ID/);
});

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const AS_IS_TREE = deepFreeze({
  "$type": "bpmn:Definitions",
  "id": "Definitions_PurchaseRequest",
  "name": "Purchase request approval (as-is)",
  "targetNamespace": "https://example.org/bpmn/neutral/purchase-request",
  "expressionLanguage": "http://www.w3.org/1999/XPath",
  "typeLanguage": "http://www.w3.org/2001/XMLSchema",
  "exporter": "engram-neutral-corpus",
  "exporterVersion": "1.0.0-draft.2",
  "rootElements": [
    {
      "$type": "bpmn:Collaboration",
      "id": "Collaboration_PurchaseRequest",
      "name": "Purchase request approval",
      "participants": [
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Organisation",
          "name": "Requesting organisation",
          "processRef": "Process_PurchaseRequest"
        },
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Supplier",
          "name": "Supplier"
        }
      ],
      "messageFlows": [
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_PurchaseOrder",
          "name": "Purchase order",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Participant_Supplier",
          "messageRef": "Message_PurchaseOrder"
        },
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_OrderConfirmation",
          "name": "Order confirmation",
          "sourceRef": "Participant_Supplier",
          "targetRef": "Event_ConfirmationReceived",
          "messageRef": "Message_OrderConfirmation"
        }
      ]
    },
    {
      "$type": "bpmn:Process",
      "id": "Process_PurchaseRequest",
      "name": "Purchase request approval",
      "isExecutable": false,
      "documentation": [
        {
          "$type": "bpmn:Documentation",
          "id": "Documentation_Process",
          "text": "Current state: paper request form, approval by the line " +
            "manager, manual re-keying of the approved request by purchasing.",
          "textFormat": "text/plain"
        }
      ],
      "laneSets": [
        {
          "$type": "bpmn:LaneSet",
          "id": "LaneSet_Organisation",
          "lanes": [
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Requester",
              "name": "Requester",
              "flowNodeRef": [
                "Event_NeedIdentified",
                "Task_FillForm",
                "Event_Rejected"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Manager",
              "name": "Line manager",
              "flowNodeRef": [
                "Task_ReviewRequest",
                "Gateway_Approved"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Purchasing",
              "name": "Purchasing",
              "flowNodeRef": [
                "Task_RekeyOrder",
                "Task_SendOrder",
                "Event_ConfirmationReceived",
                "Event_OrderPlaced"
              ]
            }
          ]
        }
      ],
      "flowElements": [
        {
          "$type": "bpmn:StartEvent",
          "id": "Event_NeedIdentified",
          "name": "Need identified",
          "isInterrupting": true,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Need_FillForm"
          ]
        },
        {
          "$type": "bpmn:ManualTask",
          "id": "Task_FillForm",
          "name": "Fill in paper request form",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Need_FillForm"
          ],
          "outgoing": [
            "Flow_FillForm_Review"
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Request",
              "targetRef": "DataObjectReference_Request"
            }
          ]
        },
        {
          "$type": "bpmn:UserTask",
          "id": "Task_ReviewRequest",
          "name": "Review request",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_FillForm_Review"
          ],
          "outgoing": [
            "Flow_Review_Approved"
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_Approved",
          "name": "Approved?",
          "gatewayDirection": "Diverging",
          "default": "Flow_Approved_No",
          "incoming": [
            "Flow_Review_Approved"
          ],
          "outgoing": [
            "Flow_Approved_Yes",
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:ManualTask",
          "id": "Task_RekeyOrder",
          "name": "Re-key request into purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Approved_Yes"
          ],
          "outgoing": [
            "Flow_Rekey_SendOrder"
          ]
        },
        {
          "$type": "bpmn:SendTask",
          "id": "Task_SendOrder",
          "name": "Send purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "messageRef": "Message_PurchaseOrder",
          "incoming": [
            "Flow_Rekey_SendOrder"
          ],
          "outgoing": [
            "Flow_SendOrder_Confirmation"
          ]
        },
        {
          "$type": "bpmn:IntermediateCatchEvent",
          "id": "Event_ConfirmationReceived",
          "name": "Order confirmation received",
          "parallelMultiple": false,
          "incoming": [
            "Flow_SendOrder_Confirmation"
          ],
          "outgoing": [
            "Flow_Confirmation_Placed"
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:MessageEventDefinition",
              "id": "MessageEventDefinition_OrderConfirmation",
              "messageRef": "Message_OrderConfirmation"
            }
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_OrderPlaced",
          "name": "Order placed",
          "incoming": [
            "Flow_Confirmation_Placed"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_Rejected",
          "name": "Request rejected",
          "incoming": [
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Request",
          "name": "Purchase request",
          "isCollection": false
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Request",
          "name": "Paper request form",
          "dataObjectRef": "DataObject_Request"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Need_FillForm",
          "sourceRef": "Event_NeedIdentified",
          "targetRef": "Task_FillForm"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_FillForm_Review",
          "sourceRef": "Task_FillForm",
          "targetRef": "Task_ReviewRequest"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Review_Approved",
          "sourceRef": "Task_ReviewRequest",
          "targetRef": "Gateway_Approved"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Task_RekeyOrder",
          "conditionExpression": {
            "$type": "bpmn:Expression",
            "id": "Expression_Approved",
            "body": "The line manager approves the request"
          }
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_No",
          "name": "No",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Event_Rejected"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Rekey_SendOrder",
          "sourceRef": "Task_RekeyOrder",
          "targetRef": "Task_SendOrder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_SendOrder_Confirmation",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Event_ConfirmationReceived"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Confirmation_Placed",
          "sourceRef": "Event_ConfirmationReceived",
          "targetRef": "Event_OrderPlaced"
        }
      ],
      "artifacts": [
        {
          "$type": "bpmn:TextAnnotation",
          "id": "TextAnnotation_Rekey",
          "text": "Manual re-keying: the approved request is typed again into the ordering tool.",
          "textFormat": "text/plain"
        },
        {
          "$type": "bpmn:Association",
          "id": "Association_Rekey",
          "associationDirection": "None",
          "sourceRef": "Task_RekeyOrder",
          "targetRef": "TextAnnotation_Rekey"
        }
      ]
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_PurchaseOrder",
      "name": "Purchase order"
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_OrderConfirmation",
      "name": "Order confirmation"
    }
  ]
});

const TO_BE_TREE = deepFreeze({
  "$type": "bpmn:Definitions",
  "id": "Definitions_PurchaseRequest",
  "name": "Purchase request approval (to-be)",
  "targetNamespace": "https://example.org/bpmn/neutral/purchase-request",
  "expressionLanguage": "http://www.w3.org/1999/XPath",
  "typeLanguage": "http://www.w3.org/2001/XMLSchema",
  "exporter": "engram-neutral-corpus",
  "exporterVersion": "1.0.0-draft.2",
  "rootElements": [
    {
      "$type": "bpmn:Collaboration",
      "id": "Collaboration_PurchaseRequest",
      "name": "Purchase request approval",
      "participants": [
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Organisation",
          "name": "Requesting organisation",
          "processRef": "Process_PurchaseRequest"
        },
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Supplier",
          "name": "Supplier"
        }
      ],
      "messageFlows": [
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_PurchaseOrder",
          "name": "Purchase order",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Participant_Supplier",
          "messageRef": "Message_PurchaseOrder"
        },
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_OrderConfirmation",
          "name": "Order confirmation",
          "sourceRef": "Participant_Supplier",
          "targetRef": "Event_ConfirmationReceived",
          "messageRef": "Message_OrderConfirmation"
        }
      ]
    },
    {
      "$type": "bpmn:Process",
      "id": "Process_PurchaseRequest",
      "name": "Purchase request approval",
      "isExecutable": false,
      "documentation": [
        {
          "$type": "bpmn:Documentation",
          "id": "Documentation_Process",
          "text": "Target state: request submitted in a portal, rule-based " +
            "approval routing, automatic creation and dispatch of the purchase order.",
          "textFormat": "text/plain"
        }
      ],
      "laneSets": [
        {
          "$type": "bpmn:LaneSet",
          "id": "LaneSet_Organisation",
          "lanes": [
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Requester",
              "name": "Requester",
              "flowNodeRef": [
                "Event_NeedIdentified",
                "Task_SubmitRequest",
                "Event_Rejected"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Manager",
              "name": "Line manager",
              "flowNodeRef": [
                "SubProcess_Approval",
                "Event_ApprovalOverdue",
                "Gateway_Approved"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_System",
              "name": "Procurement system",
              "flowNodeRef": [
                "Task_DetermineRoute",
                "Gateway_NeedsApproval",
                "Task_SendReminder",
                "Event_ReminderSent",
                "Gateway_ApprovalMerge",
                "Gateway_Split",
                "Task_CreateOrder",
                "Task_SendOrder",
                "Event_ConfirmationReceived",
                "Task_NotifyRequester",
                "Gateway_Join",
                "Event_OrderPlaced"
              ]
            }
          ]
        }
      ],
      "flowElements": [
        {
          "$type": "bpmn:StartEvent",
          "id": "Event_NeedIdentified",
          "name": "Need identified",
          "isInterrupting": true,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Need_Submit"
          ]
        },
        {
          "$type": "bpmn:UserTask",
          "id": "Task_SubmitRequest",
          "name": "Submit request in portal",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Need_Submit"
          ],
          "outgoing": [
            "Flow_Submit_Route"
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Request",
              "targetRef": "DataObjectReference_Request"
            }
          ]
        },
        {
          "$type": "bpmn:BusinessRuleTask",
          "id": "Task_DetermineRoute",
          "name": "Determine approval route",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Submit_Route"
          ],
          "outgoing": [
            "Flow_Route_NeedsApproval"
          ],
          "ioSpecification": {
            "$type": "bpmn:InputOutputSpecification",
            "id": "IoSpecification_DetermineRoute",
            "dataInputs": [
              {
                "$type": "bpmn:DataInput",
                "id": "DataInput_Request",
                "name": "Purchase request",
                "isCollection": false
              }
            ],
            "inputSets": [
              {
                "$type": "bpmn:InputSet",
                "id": "InputSet_DetermineRoute",
                "dataInputRefs": [
                  "DataInput_Request"
                ]
              }
            ],
            "outputSets": [
              {
                "$type": "bpmn:OutputSet",
                "id": "OutputSet_DetermineRoute"
              }
            ]
          },
          "dataInputAssociations": [
            {
              "$type": "bpmn:DataInputAssociation",
              "id": "DataInputAssociation_Request",
              "sourceRef": [
                "DataObjectReference_Request"
              ],
              "targetRef": "DataInput_Request"
            }
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_NeedsApproval",
          "name": "Approval required?",
          "gatewayDirection": "Diverging",
          "default": "Flow_NeedsApproval_No",
          "incoming": [
            "Flow_Route_NeedsApproval"
          ],
          "outgoing": [
            "Flow_NeedsApproval_Yes",
            "Flow_NeedsApproval_No"
          ]
        },
        {
          "$type": "bpmn:SubProcess",
          "id": "SubProcess_Approval",
          "name": "Approve request",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "triggeredByEvent": false,
          "incoming": [
            "Flow_NeedsApproval_Yes"
          ],
          "outgoing": [
            "Flow_Approval_Approved"
          ],
          "flowElements": [
            {
              "$type": "bpmn:StartEvent",
              "id": "Event_ApprovalRequested",
              "name": "Approval requested",
              "isInterrupting": true,
              "parallelMultiple": false,
              "outgoing": [
                "Flow_ApprovalRequested_Review"
              ]
            },
            {
              "$type": "bpmn:UserTask",
              "id": "Task_ReviewRequest",
              "name": "Review request",
              "completionQuantity": 1,
              "isForCompensation": false,
              "startQuantity": 1,
              "incoming": [
                "Flow_ApprovalRequested_Review"
              ],
              "outgoing": [
                "Flow_Review_DecisionRecorded"
              ]
            },
            {
              "$type": "bpmn:EndEvent",
              "id": "Event_DecisionRecorded",
              "name": "Decision recorded",
              "incoming": [
                "Flow_Review_DecisionRecorded"
              ]
            },
            {
              "$type": "bpmn:SequenceFlow",
              "id": "Flow_ApprovalRequested_Review",
              "sourceRef": "Event_ApprovalRequested",
              "targetRef": "Task_ReviewRequest"
            },
            {
              "$type": "bpmn:SequenceFlow",
              "id": "Flow_Review_DecisionRecorded",
              "sourceRef": "Task_ReviewRequest",
              "targetRef": "Event_DecisionRecorded"
            }
          ]
        },
        {
          "$type": "bpmn:BoundaryEvent",
          "id": "Event_ApprovalOverdue",
          "name": "Two days elapsed",
          "attachedToRef": "SubProcess_Approval",
          "cancelActivity": false,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Overdue_Reminder"
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:TimerEventDefinition",
              "id": "TimerEventDefinition_ApprovalOverdue",
              "timeDuration": {
                "$type": "bpmn:FormalExpression",
                "id": "Expression_ApprovalOverdue",
                "body": "P2D"
              }
            }
          ]
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_SendReminder",
          "name": "Send reminder",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Overdue_Reminder"
          ],
          "outgoing": [
            "Flow_Reminder_Sent"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_ReminderSent",
          "name": "Reminder sent",
          "incoming": [
            "Flow_Reminder_Sent"
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_Approved",
          "name": "Approved?",
          "gatewayDirection": "Diverging",
          "default": "Flow_Approved_No",
          "incoming": [
            "Flow_Approval_Approved"
          ],
          "outgoing": [
            "Flow_Approved_Yes",
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_Rejected",
          "name": "Request rejected",
          "incoming": [
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_ApprovalMerge",
          "gatewayDirection": "Converging",
          "incoming": [
            "Flow_NeedsApproval_No",
            "Flow_Approved_Yes"
          ],
          "outgoing": [
            "Flow_Merge_Split"
          ]
        },
        {
          "$type": "bpmn:ParallelGateway",
          "id": "Gateway_Split",
          "gatewayDirection": "Diverging",
          "incoming": [
            "Flow_Merge_Split"
          ],
          "outgoing": [
            "Flow_Split_CreateOrder",
            "Flow_Split_Notify"
          ]
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_CreateOrder",
          "name": "Create purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Split_CreateOrder"
          ],
          "outgoing": [
            "Flow_CreateOrder_SendOrder"
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Order",
              "targetRef": "DataObjectReference_Order"
            }
          ]
        },
        {
          "$type": "bpmn:SendTask",
          "id": "Task_SendOrder",
          "name": "Send purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "messageRef": "Message_PurchaseOrder",
          "incoming": [
            "Flow_CreateOrder_SendOrder"
          ],
          "outgoing": [
            "Flow_SendOrder_Confirmation"
          ]
        },
        {
          "$type": "bpmn:IntermediateCatchEvent",
          "id": "Event_ConfirmationReceived",
          "name": "Order confirmation received",
          "parallelMultiple": false,
          "incoming": [
            "Flow_SendOrder_Confirmation"
          ],
          "outgoing": [
            "Flow_Confirmation_Join"
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:MessageEventDefinition",
              "id": "MessageEventDefinition_OrderConfirmation",
              "messageRef": "Message_OrderConfirmation"
            }
          ]
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_NotifyRequester",
          "name": "Notify requester",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Split_Notify"
          ],
          "outgoing": [
            "Flow_Notify_Join"
          ]
        },
        {
          "$type": "bpmn:ParallelGateway",
          "id": "Gateway_Join",
          "gatewayDirection": "Converging",
          "incoming": [
            "Flow_Confirmation_Join",
            "Flow_Notify_Join"
          ],
          "outgoing": [
            "Flow_Join_Placed"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_OrderPlaced",
          "name": "Order placed",
          "incoming": [
            "Flow_Join_Placed"
          ]
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Request",
          "name": "Purchase request",
          "isCollection": false
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Request",
          "name": "Purchase request",
          "dataObjectRef": "DataObject_Request"
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Order",
          "name": "Purchase order",
          "isCollection": false
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Order",
          "name": "Purchase order",
          "dataObjectRef": "DataObject_Order"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Need_Submit",
          "sourceRef": "Event_NeedIdentified",
          "targetRef": "Task_SubmitRequest"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Submit_Route",
          "sourceRef": "Task_SubmitRequest",
          "targetRef": "Task_DetermineRoute"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Route_NeedsApproval",
          "sourceRef": "Task_DetermineRoute",
          "targetRef": "Gateway_NeedsApproval"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_NeedsApproval_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "SubProcess_Approval",
          "conditionExpression": {
            "$type": "bpmn:FormalExpression",
            "id": "Expression_NeedsApproval",
            "body": "amount > approvalThreshold"
          }
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_NeedsApproval_No",
          "name": "No",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "Gateway_ApprovalMerge"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approval_Approved",
          "sourceRef": "SubProcess_Approval",
          "targetRef": "Gateway_Approved"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Gateway_ApprovalMerge",
          "conditionExpression": {
            "$type": "bpmn:Expression",
            "id": "Expression_Approved",
            "body": "The line manager approves the request"
          }
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_No",
          "name": "No",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Event_Rejected"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Merge_Split",
          "sourceRef": "Gateway_ApprovalMerge",
          "targetRef": "Gateway_Split"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Split_CreateOrder",
          "sourceRef": "Gateway_Split",
          "targetRef": "Task_CreateOrder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_CreateOrder_SendOrder",
          "sourceRef": "Task_CreateOrder",
          "targetRef": "Task_SendOrder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_SendOrder_Confirmation",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Event_ConfirmationReceived"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Confirmation_Join",
          "sourceRef": "Event_ConfirmationReceived",
          "targetRef": "Gateway_Join"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Split_Notify",
          "sourceRef": "Gateway_Split",
          "targetRef": "Task_NotifyRequester"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Notify_Join",
          "sourceRef": "Task_NotifyRequester",
          "targetRef": "Gateway_Join"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Join_Placed",
          "sourceRef": "Gateway_Join",
          "targetRef": "Event_OrderPlaced"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Overdue_Reminder",
          "sourceRef": "Event_ApprovalOverdue",
          "targetRef": "Task_SendReminder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Reminder_Sent",
          "sourceRef": "Task_SendReminder",
          "targetRef": "Event_ReminderSent"
        }
      ],
      "artifacts": [
        {
          "$type": "bpmn:TextAnnotation",
          "id": "TextAnnotation_Threshold",
          "text": "Requests below the approval threshold are approved automatically.",
          "textFormat": "text/plain"
        },
        {
          "$type": "bpmn:Association",
          "id": "Association_Threshold",
          "associationDirection": "None",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "TextAnnotation_Threshold"
        }
      ]
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_PurchaseOrder",
      "name": "Purchase order"
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_OrderConfirmation",
      "name": "Order confirmation"
    }
  ]
});

const GOLDEN_AS_IS_XML = [
  "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
  "<bpmn:definitions xmlns:bpmn=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" " +
    "id=\"Definitions_PurchaseRequest\" name=\"Purchase request approval (as-is)\" " +
    "targetNamespace=\"https://example.org/bpmn/neutral/purchase-request\" " +
    "expressionLanguage=\"http://www.w3.org/1999/XPath\" " +
    "typeLanguage=\"http://www.w3.org/2001/XMLSchema\" exporter=\"engram-neutral-corpus\" " +
    "exporterVersion=\"1.0.0-draft.2\">",
  "  <bpmn:collaboration id=\"Collaboration_PurchaseRequest\" name=\"Purchase request approval\">",
  "    <bpmn:participant id=\"Participant_Organisation\" name=\"Requesting organisation\" " +
    "processRef=\"Process_PurchaseRequest\" />",
  "    <bpmn:participant id=\"Participant_Supplier\" name=\"Supplier\" />",
  "    <bpmn:messageFlow id=\"MessageFlow_PurchaseOrder\" name=\"Purchase order\" " +
    "sourceRef=\"Task_SendOrder\" targetRef=\"Participant_Supplier\" messageRef=\"Message_PurchaseOrder\" " +
    "/>",
  "    <bpmn:messageFlow id=\"MessageFlow_OrderConfirmation\" name=\"Order confirmation\" " +
    "sourceRef=\"Participant_Supplier\" targetRef=\"Event_ConfirmationReceived\" " +
    "messageRef=\"Message_OrderConfirmation\" />",
  "  </bpmn:collaboration>",
  "  <bpmn:process id=\"Process_PurchaseRequest\" name=\"Purchase request approval\" isExecutable=\"false\">",
  "    <bpmn:documentation id=\"Documentation_Process\" textFormat=\"text/plain\">Current state: paper " +
    "request form, approval by the line manager, manual re-keying of the approved request by " +
    "purchasing.</bpmn:documentation>",
  "    <bpmn:laneSet id=\"LaneSet_Organisation\">",
  "      <bpmn:lane id=\"Lane_Requester\" name=\"Requester\">",
  "        <bpmn:flowNodeRef>Event_NeedIdentified</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_FillForm</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_Rejected</bpmn:flowNodeRef>",
  "      </bpmn:lane>",
  "      <bpmn:lane id=\"Lane_Manager\" name=\"Line manager\">",
  "        <bpmn:flowNodeRef>Task_ReviewRequest</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Gateway_Approved</bpmn:flowNodeRef>",
  "      </bpmn:lane>",
  "      <bpmn:lane id=\"Lane_Purchasing\" name=\"Purchasing\">",
  "        <bpmn:flowNodeRef>Task_RekeyOrder</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_SendOrder</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_ConfirmationReceived</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_OrderPlaced</bpmn:flowNodeRef>",
  "      </bpmn:lane>",
  "    </bpmn:laneSet>",
  "    <bpmn:startEvent id=\"Event_NeedIdentified\" name=\"Need identified\" parallelMultiple=\"false\" " +
    "isInterrupting=\"true\">",
  "      <bpmn:outgoing>Flow_Need_FillForm</bpmn:outgoing>",
  "    </bpmn:startEvent>",
  "    <bpmn:manualTask id=\"Task_FillForm\" name=\"Fill in paper request form\" " +
    "isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Need_FillForm</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_FillForm_Review</bpmn:outgoing>",
  "      <bpmn:dataOutputAssociation id=\"DataOutputAssociation_Request\">",
  "        <bpmn:targetRef>DataObjectReference_Request</bpmn:targetRef>",
  "      </bpmn:dataOutputAssociation>",
  "    </bpmn:manualTask>",
  "    <bpmn:userTask id=\"Task_ReviewRequest\" name=\"Review request\" isForCompensation=\"false\" " +
    "startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_FillForm_Review</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Review_Approved</bpmn:outgoing>",
  "    </bpmn:userTask>",
  "    <bpmn:exclusiveGateway id=\"Gateway_Approved\" name=\"Approved?\" gatewayDirection=\"Diverging\" " +
    "default=\"Flow_Approved_No\">",
  "      <bpmn:incoming>Flow_Review_Approved</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Approved_Yes</bpmn:outgoing>",
  "      <bpmn:outgoing>Flow_Approved_No</bpmn:outgoing>",
  "    </bpmn:exclusiveGateway>",
  "    <bpmn:manualTask id=\"Task_RekeyOrder\" name=\"Re-key request into purchase order\" " +
    "isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Approved_Yes</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Rekey_SendOrder</bpmn:outgoing>",
  "    </bpmn:manualTask>",
  "    <bpmn:sendTask id=\"Task_SendOrder\" name=\"Send purchase order\" isForCompensation=\"false\" " +
    "startQuantity=\"1\" completionQuantity=\"1\" messageRef=\"Message_PurchaseOrder\">",
  "      <bpmn:incoming>Flow_Rekey_SendOrder</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_SendOrder_Confirmation</bpmn:outgoing>",
  "    </bpmn:sendTask>",
  "    <bpmn:intermediateCatchEvent id=\"Event_ConfirmationReceived\" name=\"Order confirmation " +
    "received\" parallelMultiple=\"false\">",
  "      <bpmn:incoming>Flow_SendOrder_Confirmation</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Confirmation_Placed</bpmn:outgoing>",
  "      <bpmn:messageEventDefinition id=\"MessageEventDefinition_OrderConfirmation\" " +
    "messageRef=\"Message_OrderConfirmation\" />",
  "    </bpmn:intermediateCatchEvent>",
  "    <bpmn:endEvent id=\"Event_OrderPlaced\" name=\"Order placed\">",
  "      <bpmn:incoming>Flow_Confirmation_Placed</bpmn:incoming>",
  "    </bpmn:endEvent>",
  "    <bpmn:endEvent id=\"Event_Rejected\" name=\"Request rejected\">",
  "      <bpmn:incoming>Flow_Approved_No</bpmn:incoming>",
  "    </bpmn:endEvent>",
  "    <bpmn:dataObject id=\"DataObject_Request\" name=\"Purchase request\" isCollection=\"false\" />",
  "    <bpmn:dataObjectReference id=\"DataObjectReference_Request\" name=\"Paper request form\" " +
    "dataObjectRef=\"DataObject_Request\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Need_FillForm\" sourceRef=\"Event_NeedIdentified\" " +
    "targetRef=\"Task_FillForm\" />",
  "    <bpmn:sequenceFlow id=\"Flow_FillForm_Review\" sourceRef=\"Task_FillForm\" " +
    "targetRef=\"Task_ReviewRequest\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Review_Approved\" sourceRef=\"Task_ReviewRequest\" " +
    "targetRef=\"Gateway_Approved\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Approved_Yes\" name=\"Yes\" sourceRef=\"Gateway_Approved\" " +
    "targetRef=\"Task_RekeyOrder\">",
  "      <bpmn:conditionExpression id=\"Expression_Approved\">The line manager approves the " +
    "request</bpmn:conditionExpression>",
  "    </bpmn:sequenceFlow>",
  "    <bpmn:sequenceFlow id=\"Flow_Approved_No\" name=\"No\" sourceRef=\"Gateway_Approved\" " +
    "targetRef=\"Event_Rejected\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Rekey_SendOrder\" sourceRef=\"Task_RekeyOrder\" targetRef=\"Task_SendOrder\" />",
  "    <bpmn:sequenceFlow id=\"Flow_SendOrder_Confirmation\" sourceRef=\"Task_SendOrder\" " +
    "targetRef=\"Event_ConfirmationReceived\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Confirmation_Placed\" sourceRef=\"Event_ConfirmationReceived\" " +
    "targetRef=\"Event_OrderPlaced\" />",
  "    <bpmn:textAnnotation id=\"TextAnnotation_Rekey\" textFormat=\"text/plain\">",
  "      <bpmn:text>Manual re-keying: the approved request is typed again into the ordering tool.</bpmn:text>",
  "    </bpmn:textAnnotation>",
  "    <bpmn:association id=\"Association_Rekey\" associationDirection=\"None\" " +
    "sourceRef=\"Task_RekeyOrder\" targetRef=\"TextAnnotation_Rekey\" />",
  "  </bpmn:process>",
  "  <bpmn:message id=\"Message_PurchaseOrder\" name=\"Purchase order\" />",
  "  <bpmn:message id=\"Message_OrderConfirmation\" name=\"Order confirmation\" />",
  "</bpmn:definitions>",
].join("\n") + "\n";

const GOLDEN_TO_BE_XML = [
  "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
  "<bpmn:definitions xmlns:bpmn=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" " +
    "xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" id=\"Definitions_PurchaseRequest\" " +
    "name=\"Purchase request approval (to-be)\" " +
    "targetNamespace=\"https://example.org/bpmn/neutral/purchase-request\" " +
    "expressionLanguage=\"http://www.w3.org/1999/XPath\" " +
    "typeLanguage=\"http://www.w3.org/2001/XMLSchema\" exporter=\"engram-neutral-corpus\" " +
    "exporterVersion=\"1.0.0-draft.2\">",
  "  <bpmn:collaboration id=\"Collaboration_PurchaseRequest\" name=\"Purchase request approval\">",
  "    <bpmn:participant id=\"Participant_Organisation\" name=\"Requesting organisation\" " +
    "processRef=\"Process_PurchaseRequest\" />",
  "    <bpmn:participant id=\"Participant_Supplier\" name=\"Supplier\" />",
  "    <bpmn:messageFlow id=\"MessageFlow_PurchaseOrder\" name=\"Purchase order\" " +
    "sourceRef=\"Task_SendOrder\" targetRef=\"Participant_Supplier\" messageRef=\"Message_PurchaseOrder\" " +
    "/>",
  "    <bpmn:messageFlow id=\"MessageFlow_OrderConfirmation\" name=\"Order confirmation\" " +
    "sourceRef=\"Participant_Supplier\" targetRef=\"Event_ConfirmationReceived\" " +
    "messageRef=\"Message_OrderConfirmation\" />",
  "  </bpmn:collaboration>",
  "  <bpmn:process id=\"Process_PurchaseRequest\" name=\"Purchase request approval\" isExecutable=\"false\">",
  "    <bpmn:documentation id=\"Documentation_Process\" textFormat=\"text/plain\">Target state: request " +
    "submitted in a portal, rule-based approval routing, automatic creation and dispatch of the " +
    "purchase order.</bpmn:documentation>",
  "    <bpmn:laneSet id=\"LaneSet_Organisation\">",
  "      <bpmn:lane id=\"Lane_Requester\" name=\"Requester\">",
  "        <bpmn:flowNodeRef>Event_NeedIdentified</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_SubmitRequest</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_Rejected</bpmn:flowNodeRef>",
  "      </bpmn:lane>",
  "      <bpmn:lane id=\"Lane_Manager\" name=\"Line manager\">",
  "        <bpmn:flowNodeRef>SubProcess_Approval</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_ApprovalOverdue</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Gateway_Approved</bpmn:flowNodeRef>",
  "      </bpmn:lane>",
  "      <bpmn:lane id=\"Lane_System\" name=\"Procurement system\">",
  "        <bpmn:flowNodeRef>Task_DetermineRoute</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Gateway_NeedsApproval</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_SendReminder</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_ReminderSent</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Gateway_ApprovalMerge</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Gateway_Split</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_CreateOrder</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_SendOrder</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_ConfirmationReceived</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Task_NotifyRequester</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Gateway_Join</bpmn:flowNodeRef>",
  "        <bpmn:flowNodeRef>Event_OrderPlaced</bpmn:flowNodeRef>",
  "      </bpmn:lane>",
  "    </bpmn:laneSet>",
  "    <bpmn:startEvent id=\"Event_NeedIdentified\" name=\"Need identified\" parallelMultiple=\"false\" " +
    "isInterrupting=\"true\">",
  "      <bpmn:outgoing>Flow_Need_Submit</bpmn:outgoing>",
  "    </bpmn:startEvent>",
  "    <bpmn:userTask id=\"Task_SubmitRequest\" name=\"Submit request in portal\" " +
    "isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Need_Submit</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Submit_Route</bpmn:outgoing>",
  "      <bpmn:dataOutputAssociation id=\"DataOutputAssociation_Request\">",
  "        <bpmn:targetRef>DataObjectReference_Request</bpmn:targetRef>",
  "      </bpmn:dataOutputAssociation>",
  "    </bpmn:userTask>",
  "    <bpmn:businessRuleTask id=\"Task_DetermineRoute\" name=\"Determine approval route\" " +
    "isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Submit_Route</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Route_NeedsApproval</bpmn:outgoing>",
  "      <bpmn:ioSpecification id=\"IoSpecification_DetermineRoute\">",
  "        <bpmn:dataInput id=\"DataInput_Request\" name=\"Purchase request\" isCollection=\"false\" />",
  "        <bpmn:inputSet id=\"InputSet_DetermineRoute\">",
  "          <bpmn:dataInputRefs>DataInput_Request</bpmn:dataInputRefs>",
  "        </bpmn:inputSet>",
  "        <bpmn:outputSet id=\"OutputSet_DetermineRoute\" />",
  "      </bpmn:ioSpecification>",
  "      <bpmn:dataInputAssociation id=\"DataInputAssociation_Request\">",
  "        <bpmn:sourceRef>DataObjectReference_Request</bpmn:sourceRef>",
  "        <bpmn:targetRef>DataInput_Request</bpmn:targetRef>",
  "      </bpmn:dataInputAssociation>",
  "    </bpmn:businessRuleTask>",
  "    <bpmn:exclusiveGateway id=\"Gateway_NeedsApproval\" name=\"Approval required?\" " +
    "gatewayDirection=\"Diverging\" default=\"Flow_NeedsApproval_No\">",
  "      <bpmn:incoming>Flow_Route_NeedsApproval</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_NeedsApproval_Yes</bpmn:outgoing>",
  "      <bpmn:outgoing>Flow_NeedsApproval_No</bpmn:outgoing>",
  "    </bpmn:exclusiveGateway>",
  "    <bpmn:subProcess id=\"SubProcess_Approval\" name=\"Approve request\" isForCompensation=\"false\" " +
    "startQuantity=\"1\" completionQuantity=\"1\" triggeredByEvent=\"false\">",
  "      <bpmn:incoming>Flow_NeedsApproval_Yes</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Approval_Approved</bpmn:outgoing>",
  "      <bpmn:startEvent id=\"Event_ApprovalRequested\" name=\"Approval requested\" " +
    "parallelMultiple=\"false\" isInterrupting=\"true\">",
  "        <bpmn:outgoing>Flow_ApprovalRequested_Review</bpmn:outgoing>",
  "      </bpmn:startEvent>",
  "      <bpmn:userTask id=\"Task_ReviewRequest\" name=\"Review request\" isForCompensation=\"false\" " +
    "startQuantity=\"1\" completionQuantity=\"1\">",
  "        <bpmn:incoming>Flow_ApprovalRequested_Review</bpmn:incoming>",
  "        <bpmn:outgoing>Flow_Review_DecisionRecorded</bpmn:outgoing>",
  "      </bpmn:userTask>",
  "      <bpmn:endEvent id=\"Event_DecisionRecorded\" name=\"Decision recorded\">",
  "        <bpmn:incoming>Flow_Review_DecisionRecorded</bpmn:incoming>",
  "      </bpmn:endEvent>",
  "      <bpmn:sequenceFlow id=\"Flow_ApprovalRequested_Review\" sourceRef=\"Event_ApprovalRequested\" " +
    "targetRef=\"Task_ReviewRequest\" />",
  "      <bpmn:sequenceFlow id=\"Flow_Review_DecisionRecorded\" sourceRef=\"Task_ReviewRequest\" " +
    "targetRef=\"Event_DecisionRecorded\" />",
  "    </bpmn:subProcess>",
  "    <bpmn:boundaryEvent id=\"Event_ApprovalOverdue\" name=\"Two days elapsed\" " +
    "parallelMultiple=\"false\" cancelActivity=\"false\" attachedToRef=\"SubProcess_Approval\">",
  "      <bpmn:outgoing>Flow_Overdue_Reminder</bpmn:outgoing>",
  "      <bpmn:timerEventDefinition id=\"TimerEventDefinition_ApprovalOverdue\">",
  "        <bpmn:timeDuration xsi:type=\"bpmn:tFormalExpression\" " +
    "id=\"Expression_ApprovalOverdue\">P2D</bpmn:timeDuration>",
  "      </bpmn:timerEventDefinition>",
  "    </bpmn:boundaryEvent>",
  "    <bpmn:serviceTask id=\"Task_SendReminder\" name=\"Send reminder\" isForCompensation=\"false\" " +
    "startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Overdue_Reminder</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Reminder_Sent</bpmn:outgoing>",
  "    </bpmn:serviceTask>",
  "    <bpmn:endEvent id=\"Event_ReminderSent\" name=\"Reminder sent\">",
  "      <bpmn:incoming>Flow_Reminder_Sent</bpmn:incoming>",
  "    </bpmn:endEvent>",
  "    <bpmn:exclusiveGateway id=\"Gateway_Approved\" name=\"Approved?\" gatewayDirection=\"Diverging\" " +
    "default=\"Flow_Approved_No\">",
  "      <bpmn:incoming>Flow_Approval_Approved</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Approved_Yes</bpmn:outgoing>",
  "      <bpmn:outgoing>Flow_Approved_No</bpmn:outgoing>",
  "    </bpmn:exclusiveGateway>",
  "    <bpmn:endEvent id=\"Event_Rejected\" name=\"Request rejected\">",
  "      <bpmn:incoming>Flow_Approved_No</bpmn:incoming>",
  "    </bpmn:endEvent>",
  "    <bpmn:exclusiveGateway id=\"Gateway_ApprovalMerge\" gatewayDirection=\"Converging\">",
  "      <bpmn:incoming>Flow_NeedsApproval_No</bpmn:incoming>",
  "      <bpmn:incoming>Flow_Approved_Yes</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Merge_Split</bpmn:outgoing>",
  "    </bpmn:exclusiveGateway>",
  "    <bpmn:parallelGateway id=\"Gateway_Split\" gatewayDirection=\"Diverging\">",
  "      <bpmn:incoming>Flow_Merge_Split</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Split_CreateOrder</bpmn:outgoing>",
  "      <bpmn:outgoing>Flow_Split_Notify</bpmn:outgoing>",
  "    </bpmn:parallelGateway>",
  "    <bpmn:serviceTask id=\"Task_CreateOrder\" name=\"Create purchase order\" " +
    "isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Split_CreateOrder</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_CreateOrder_SendOrder</bpmn:outgoing>",
  "      <bpmn:dataOutputAssociation id=\"DataOutputAssociation_Order\">",
  "        <bpmn:targetRef>DataObjectReference_Order</bpmn:targetRef>",
  "      </bpmn:dataOutputAssociation>",
  "    </bpmn:serviceTask>",
  "    <bpmn:sendTask id=\"Task_SendOrder\" name=\"Send purchase order\" isForCompensation=\"false\" " +
    "startQuantity=\"1\" completionQuantity=\"1\" messageRef=\"Message_PurchaseOrder\">",
  "      <bpmn:incoming>Flow_CreateOrder_SendOrder</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_SendOrder_Confirmation</bpmn:outgoing>",
  "    </bpmn:sendTask>",
  "    <bpmn:intermediateCatchEvent id=\"Event_ConfirmationReceived\" name=\"Order confirmation " +
    "received\" parallelMultiple=\"false\">",
  "      <bpmn:incoming>Flow_SendOrder_Confirmation</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Confirmation_Join</bpmn:outgoing>",
  "      <bpmn:messageEventDefinition id=\"MessageEventDefinition_OrderConfirmation\" " +
    "messageRef=\"Message_OrderConfirmation\" />",
  "    </bpmn:intermediateCatchEvent>",
  "    <bpmn:serviceTask id=\"Task_NotifyRequester\" name=\"Notify requester\" " +
    "isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
  "      <bpmn:incoming>Flow_Split_Notify</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Notify_Join</bpmn:outgoing>",
  "    </bpmn:serviceTask>",
  "    <bpmn:parallelGateway id=\"Gateway_Join\" gatewayDirection=\"Converging\">",
  "      <bpmn:incoming>Flow_Confirmation_Join</bpmn:incoming>",
  "      <bpmn:incoming>Flow_Notify_Join</bpmn:incoming>",
  "      <bpmn:outgoing>Flow_Join_Placed</bpmn:outgoing>",
  "    </bpmn:parallelGateway>",
  "    <bpmn:endEvent id=\"Event_OrderPlaced\" name=\"Order placed\">",
  "      <bpmn:incoming>Flow_Join_Placed</bpmn:incoming>",
  "    </bpmn:endEvent>",
  "    <bpmn:dataObject id=\"DataObject_Request\" name=\"Purchase request\" isCollection=\"false\" />",
  "    <bpmn:dataObjectReference id=\"DataObjectReference_Request\" name=\"Purchase request\" " +
    "dataObjectRef=\"DataObject_Request\" />",
  "    <bpmn:dataObject id=\"DataObject_Order\" name=\"Purchase order\" isCollection=\"false\" />",
  "    <bpmn:dataObjectReference id=\"DataObjectReference_Order\" name=\"Purchase order\" " +
    "dataObjectRef=\"DataObject_Order\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Need_Submit\" sourceRef=\"Event_NeedIdentified\" " +
    "targetRef=\"Task_SubmitRequest\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Submit_Route\" sourceRef=\"Task_SubmitRequest\" " +
    "targetRef=\"Task_DetermineRoute\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Route_NeedsApproval\" sourceRef=\"Task_DetermineRoute\" " +
    "targetRef=\"Gateway_NeedsApproval\" />",
  "    <bpmn:sequenceFlow id=\"Flow_NeedsApproval_Yes\" name=\"Yes\" sourceRef=\"Gateway_NeedsApproval\" " +
    "targetRef=\"SubProcess_Approval\">",
  "      <bpmn:conditionExpression xsi:type=\"bpmn:tFormalExpression\" " +
    "id=\"Expression_NeedsApproval\">amount &gt; approvalThreshold</bpmn:conditionExpression>",
  "    </bpmn:sequenceFlow>",
  "    <bpmn:sequenceFlow id=\"Flow_NeedsApproval_No\" name=\"No\" sourceRef=\"Gateway_NeedsApproval\" " +
    "targetRef=\"Gateway_ApprovalMerge\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Approval_Approved\" sourceRef=\"SubProcess_Approval\" " +
    "targetRef=\"Gateway_Approved\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Approved_Yes\" name=\"Yes\" sourceRef=\"Gateway_Approved\" " +
    "targetRef=\"Gateway_ApprovalMerge\">",
  "      <bpmn:conditionExpression id=\"Expression_Approved\">The line manager approves the " +
    "request</bpmn:conditionExpression>",
  "    </bpmn:sequenceFlow>",
  "    <bpmn:sequenceFlow id=\"Flow_Approved_No\" name=\"No\" sourceRef=\"Gateway_Approved\" " +
    "targetRef=\"Event_Rejected\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Merge_Split\" sourceRef=\"Gateway_ApprovalMerge\" targetRef=\"Gateway_Split\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Split_CreateOrder\" sourceRef=\"Gateway_Split\" " +
    "targetRef=\"Task_CreateOrder\" />",
  "    <bpmn:sequenceFlow id=\"Flow_CreateOrder_SendOrder\" sourceRef=\"Task_CreateOrder\" " +
    "targetRef=\"Task_SendOrder\" />",
  "    <bpmn:sequenceFlow id=\"Flow_SendOrder_Confirmation\" sourceRef=\"Task_SendOrder\" " +
    "targetRef=\"Event_ConfirmationReceived\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Confirmation_Join\" sourceRef=\"Event_ConfirmationReceived\" " +
    "targetRef=\"Gateway_Join\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Split_Notify\" sourceRef=\"Gateway_Split\" targetRef=\"Task_NotifyRequester\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Notify_Join\" sourceRef=\"Task_NotifyRequester\" targetRef=\"Gateway_Join\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Join_Placed\" sourceRef=\"Gateway_Join\" targetRef=\"Event_OrderPlaced\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Overdue_Reminder\" sourceRef=\"Event_ApprovalOverdue\" " +
    "targetRef=\"Task_SendReminder\" />",
  "    <bpmn:sequenceFlow id=\"Flow_Reminder_Sent\" sourceRef=\"Task_SendReminder\" " +
    "targetRef=\"Event_ReminderSent\" />",
  "    <bpmn:textAnnotation id=\"TextAnnotation_Threshold\" textFormat=\"text/plain\">",
  "      <bpmn:text>Requests below the approval threshold are approved automatically.</bpmn:text>",
  "    </bpmn:textAnnotation>",
  "    <bpmn:association id=\"Association_Threshold\" associationDirection=\"None\" " +
    "sourceRef=\"Gateway_NeedsApproval\" targetRef=\"TextAnnotation_Threshold\" />",
  "  </bpmn:process>",
  "  <bpmn:message id=\"Message_PurchaseOrder\" name=\"Purchase order\" />",
  "  <bpmn:message id=\"Message_OrderConfirmation\" name=\"Order confirmation\" />",
  "</bpmn:definitions>",
].join("\n") + "\n";

describe("bpmn@2 lowering tables, escaping, and tag resolution (L2b-1)", () => {
  it("builds immutable cached tables and honours custom inputs without mutating them", () => {
    const tables = getLowerTables();
    expect(getLowerTables()).toBe(tables);
    expect(tables.nsUri).toBe("http://www.omg.org/spec/BPMN/20100524/MODEL");
    expect(tables.typePrefix).toBe("t");
    expect(tables.childOrderByType.size).toBe(108);
    expect([...tables.localSchemaSlots]).toStrictEqual([
      "CorrelationPropertyRetrievalExpression.messagePath",
      "CorrelationPropertyBinding.dataPath",
      "ComplexBehaviorDefinition.condition",
      "ComplexBehaviorDefinition.event",
    ]);
    expect(Object.isFrozen(tables)).toBe(true);
    for (const [typeName, order] of tables.childOrderByType) {
      expect(Object.isFrozen(order), typeName).toBe(true);
    }

    const mutableOrder = ["first", "second"];
    const customInputs: LowerTablesInputs = {
      descriptor: {
        name: "Custom",
        uri: "urn:custom",
        prefix: "acme",
        xml: { tagAlias: "lowerCase", typePrefix: "x" },
        enumerations: [],
        types: [],
      },
      childOrder: { byType: { Definitions: mutableOrder } },
      slotNamed: { slotNamed: [{ slotId: "Definitions.item", rule: "local-schema-element" }] },
    };
    const custom = createLowerTables(customInputs);
    expect(custom.nsUri).toBe("urn:custom");
    expect(custom.typePrefix).toBe("x");
    expect(Object.isFrozen(custom.childOrderByType.get("Definitions"))).toBe(true);
    expect(Object.isFrozen(mutableOrder)).toBe(false);
    expect([...custom.localSchemaSlots]).toStrictEqual(["Definitions.item"]);
    expect(getLowerTables({ lowerTables: custom })).toBe(custom);
    expect(getLowerTables({ lowerInputs: customInputs }).nsUri).toBe("urn:custom");
    expect(getLowerTables({
      lowerInputs: { childOrder: { byType: { Custom: ["x"] } } },
    }).childOrderByType.get("Custom")).toStrictEqual(["x"]);
    expect([...getLowerTables({
      lowerInputs: { slotNamed: { slotNamed: [{ slotId: "A.b", rule: "local-schema-element" }] } },
    }).localSchemaSlots]).toStrictEqual(["A.b"]);
    expect(getLowerTables({
      inputs: {
        descriptor: customInputs.descriptor!,
        tiers: { core: [], extended: [], out: [] },
        excluded: { global: [], perType: [] },
        requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
      },
    }).nsUri).toBe("urn:custom");
    const overrideRes = getLowerTables({
      inputs: {
        descriptor: {
          ...customInputs.descriptor!,
          uri: "urn:from-inputs",
          xml: { tagAlias: "lowerCase", typePrefix: "i" },
        },
        tiers: { core: [], extended: [], out: [] },
        excluded: { global: [], perType: [] },
        requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
      },
      lowerInputs: {
        descriptor: {
          ...customInputs.descriptor!,
          uri: "urn:from-lower",
          xml: { tagAlias: "lowerCase", typePrefix: "l" },
        },
      },
    });
    expect(overrideRes.nsUri).toBe("urn:from-lower");
    expect(overrideRes.typePrefix).toBe("l");

    const err = new BpmnLoweringError("S-1", "bad tree");
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("BpmnLoweringError");
    expect(err.code).toBe("S-1");
    expect(err.message).toBe("S-1: bad tree");
    expect(err.findings).toStrictEqual([]);
  });

  it("escapes W-7 XML text and attribute values and formats scalars deterministically", () => {
    expect(escapeXmlText("a & b < c > d \"q\"\t\n\r")).toBe("a &amp; b &lt; c &gt; d \"q\"\t\n&#xD;");
    expect(escapeXmlAttr("a & b < c > d \"q\"\t\n\r")).toBe("a &amp; b &lt; c &gt; d &quot;q&quot;&#x9;&#xA;&#xD;");
    expect(escapeXmlText("a & 1 & <b < c> > d \"q\" \"r\"\t\t\n\n\r\r")).toBe(
      "a &amp; 1 &amp; &lt;b &lt; c&gt; &gt; d \"q\" \"r\"\t\t\n\n&#xD;&#xD;",
    );
    expect(escapeXmlAttr("a & 1 & <b < c> > d \"q\" \"r\"\t\t\n\n\r\r")).toBe(
      "a &amp; 1 &amp; &lt;b &lt; c&gt; &gt; d &quot;q&quot; &quot;r&quot;&#x9;&#x9;&#xA;&#xA;&#xD;&#xD;",
    );
    expect(formatXmlScalar(false)).toBe("false");
    expect(formatXmlScalar(true)).toBe("true");
    expect(formatXmlScalar(0)).toBe("0");
    expect(formatXmlScalar(-0)).toBe("0");
    expect(formatXmlScalar(42)).toBe("42");
    expect(formatXmlScalar(-7)).toBe("-7");
    expect(formatXmlScalar("")).toBe("");
    expect(formatXmlScalar("ok")).toBe("ok");
    expect(lowerFirst("UserTask")).toBe("userTask");
  });

  it("resolves W-2 slot-named vs type-named tags and W-5 xsi:type", () => {
    const index = getTreeIndex();
    const tables = getLowerTables();

    const ioSpecSlot = index.typeMap.get("Task")!.slots.get("ioSpecification")!;
    expect(resolveChildTag(ioSpecSlot, "InputOutputSpecification", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:ioSpecification",
    });

    const condSlot = index.typeMap.get("SequenceFlow")!.slots.get("conditionExpression")!;
    expect(resolveChildTag(condSlot, "Expression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:conditionExpression",
    });
    expect(resolveChildTag(condSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:conditionExpression",
      xsiType: "bpmn:tFormalExpression",
    });

    const msgPathSlot = index.typeMap.get("CorrelationPropertyRetrievalExpression")!.slots.get("messagePath")!;
    expect(resolveChildTag(msgPathSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:messagePath",
    });
    const dataPathSlot = index.typeMap.get("CorrelationPropertyBinding")!.slots.get("dataPath")!;
    expect(resolveChildTag(dataPathSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:dataPath",
    });
    const cbdCondSlot = index.typeMap.get("ComplexBehaviorDefinition")!.slots.get("condition")!;
    expect(resolveChildTag(cbdCondSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:condition",
    });
    const cbdEventSlot = index.typeMap.get("ComplexBehaviorDefinition")!.slots.get("event")!;
    expect(resolveChildTag(cbdEventSlot, "ImplicitThrowEvent", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:event",
    });

    const flowElSlot = index.typeMap.get("Process")!.slots.get("flowElements")!;
    expect(resolveChildTag(flowElSlot, "UserTask", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:userTask",
    });

    const emptyLocal = createLowerTables({
      slotNamed: { slotNamed: [] },
    });
    expect(resolveChildTag(ioSpecSlot, "InputOutputSpecification", emptyLocal, "bpmn")).toStrictEqual({
      tag: "bpmn:ioSpecification",
    });
    expect(resolveChildTag(condSlot, "FormalExpression", emptyLocal, "bpmn")).toStrictEqual({
      tag: "bpmn:conditionExpression",
      xsiType: "bpmn:tFormalExpression",
    });
    expect(resolveChildTag(cbdEventSlot, "ImplicitThrowEvent", emptyLocal, "bpmn")).toStrictEqual({
      tag: "bpmn:implicitThrowEvent",
    });
  });
});


function reverseObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseObjectKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).reverse()) {
      out[key] = reverseObjectKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

function makeBaseDoc(
  extraDefs: Record<string, unknown> = {},
  extraProc: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    $type: "bpmn:Definitions",
    id: "Defs_1",
    targetNamespace: "https://example.org/bpmn",
    expressionLanguage: "http://www.w3.org/1999/XPath",
    typeLanguage: "http://www.w3.org/2001/XMLSchema",
    rootElements: [
      {
        $type: "bpmn:Process",
        id: "Proc_1",
        isExecutable: false,
        ...extraProc,
      },
    ],
    ...extraDefs,
  };
}

function expectLoweringCode(
  fn: () => unknown,
  code: LoweringErrorCode,
  expectedMessage: string,
  expectedFindings: readonly TreeFinding[] = [],
): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(BpmnLoweringError);
  const err = caught as BpmnLoweringError;
  expect(err.code).toBe(code);
  expect(err.message).toBe(expectedMessage);
  expect(err.findings).toStrictEqual(expectedFindings);
}

describe("bpmn@2 lowerToSemanticXml (W-1 to W-7, L-1 to L-7, L2b-2)", () => {
  it("lowers both §6.7 neutral examples to exact golden bytes and digests", () => {
    expect(sha256Hex(canonicalBytes(AS_IS_TREE))).toBe(
      "510bedbfafede13d314906b0ecff48c42f0d924002af7b826ab798db4d6eca36",
    );
    expect(sha256Hex(canonicalBytes(TO_BE_TREE))).toBe(
      "7944763e37fdfd038be963ea05acde94b236bb7c21d99b681a775d3f2b3b9fc8",
    );

    const asIs = lowerToSemanticXml(AS_IS_TREE);
    expect(asIs.diagnostics).toStrictEqual([]);
    expect(asIs.xml).toBe(GOLDEN_AS_IS_XML);
    expect(Buffer.byteLength(asIs.xml, "utf8")).toBe(6618);
    expect(sha256Hex(asIs.xml)).toBe("7b1ab203c01ed328b065a4c7d764a17dd7b508ce558f25f548914727f48df6d4");

    const toBe = lowerToSemanticXml(TO_BE_TREE);
    expect(toBe.diagnostics).toStrictEqual([]);
    expect(toBe.xml).toBe(GOLDEN_TO_BE_XML);
    expect(Buffer.byteLength(toBe.xml, "utf8")).toBe(13213);
    expect(sha256Hex(toBe.xml)).toBe("a3e3cb646ec3075f16987575812123074c591a4576f2fde889542f69142bcfec");

    for (const xml of [asIs.xml, toBe.xml]) {
      expect(xml.includes("\r")).toBe(false);
      expect(xml.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")).toBe(true);
      expect(xml.endsWith("</bpmn:definitions>\n")).toBe(true);
      expect(xml.includes("bpmndi")).toBe(false);
      expect(xml.includes("extensionElements")).toBe(false);
    }
  });

  it("is deterministic across repeated invocations and reversed JS property insertion order (L-4)", () => {
    for (let i = 0; i < 5; i++) {
      expect(lowerToSemanticXml(AS_IS_TREE).xml).toBe(GOLDEN_AS_IS_XML);
      expect(lowerToSemanticXml(TO_BE_TREE).xml).toBe(GOLDEN_TO_BE_XML);
    }
    const reversedToBe = reverseObjectKeys(structuredClone(TO_BE_TREE));
    expect(lowerToSemanticXml(reversedToBe).xml).toBe(GOLDEN_TO_BE_XML);
  });

  it("refuses invalid trees and unmapped child slots with typed codes (L-1, W-4)", () => {
    expectLoweringCode(
      () => lowerToSemanticXml({ $type: "bpmn:Process", id: "P1" }),
      "S-1",
      "S-1: root must be a bpmn:Definitions object",
      [{ code: "S-1", level: "error", path: "$", message: "root must be a bpmn:Definitions object" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ rootElements: [{ $type: "bpmn:Choreography", id: "Ch_1" }] })),
      "S-2",
      "S-2: out type bpmn:Choreography",
      [{ code: "S-2", level: "error", path: "$.rootElements[0]", message: "out type bpmn:Choreography" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ $attrs: { a: "1" } })),
      "S-3",
      "S-3: $attrs is not allowed",
      [
        { code: "S-3", level: "error", path: "$.$attrs", message: "$attrs is not allowed" },
        { code: "N-4", level: "error", path: "$.$attrs", message: "$attrs is not allowed in normal form" },
      ],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ name: 42 })),
      "S-4",
      "S-4: expected String",
      [{ code: "S-4", level: "error", path: "$.name", message: "expected String" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ id: "_bad" })),
      "S-5",
      "S-5: invalid id _bad",
      [{ code: "S-5", level: "error", path: "$.id", message: "invalid id _bad" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ name: ["bad"] })),
      "S-6",
      "S-6: single-valued slot must not hold an array",
      [{ code: "S-6", level: "error", path: "$.name", message: "single-valued slot must not hold an array" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({
        rootElements: [
          {
            $type: "bpmn:Collaboration",
            id: "C_1",
            isClosed: false,
            participants: [{ $type: "bpmn:Participant", id: "Part_1", processRef: "Missing_Proc" }],
          },
          { $type: "bpmn:Process", id: "Proc_1", isExecutable: false },
        ],
      })),
      "S-7",
      "S-7: Missing_Proc resolves to nothing",
      [{
        code: "S-7",
        level: "error",
        path: "$.rootElements[0].participants[0].processRef",
        message: "Missing_Proc resolves to nothing",
      }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ name: null })),
      "S-8",
      "S-8: null value is not allowed",
      [{ code: "S-8", level: "error", path: "$.name", message: "null value is not allowed" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ name: "Bad\u0007" })),
      "S-9",
      "S-9: invalid XML 1.0 character",
      [{ code: "S-9", level: "error", path: "$.name", message: "invalid XML 1.0 character" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({}, {
        documentation: Array.from({ length: 10_001 }, (_, i) => ({
          $type: "bpmn:Documentation", id: `D_${i}`, textFormat: "text/plain",
        })),
      })),
      "S-10",
      "S-10: array exceeds 10000 items",
      [{
        code: "S-10",
        level: "error",
        path: "$.rootElements[0].documentation",
        message: "array exceeds 10000 items",
      }],
    );
    expectLoweringCode(() => {
      const bad = makeBaseDoc();
      delete bad["targetNamespace"];
      return lowerToSemanticXml(bad);
    }, "S-11", "S-11: required slot Definitions.targetNamespace", [{
      code: "S-11",
      level: "error",
      path: "$.targetNamespace",
      message: "required slot Definitions.targetNamespace",
    }]);
    expectLoweringCode(() => {
      const bad = makeBaseDoc();
      delete bad["expressionLanguage"];
      return lowerToSemanticXml(bad);
    }, "N-1", "N-1: default not explicit on Definitions.expressionLanguage", [{
      code: "N-1",
      level: "error",
      path: "$.expressionLanguage",
      message: "default not explicit on Definitions.expressionLanguage",
    }]);
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({}, {
        flowElements: [{ $type: "bpmn:Task", isForCompensation: false, startQuantity: 1, completionQuantity: 1 }],
      })),
      "N-2",
      "N-2: id-bearing element requires an id",
      [{
        code: "N-2",
        level: "error",
        path: "$.rootElements[0].flowElements[0].id",
        message: "id-bearing element requires an id",
      }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({
        imports: [{ $type: "bpmn:Import", id: "I_1", namespace: "u", location: "l", importType: "t" }],
      })),
      "S-3",
      "S-3: unknown slot",
      [
        { code: "S-3", level: "error", path: "$.imports[0].id", message: "unknown slot" },
        { code: "N-2", level: "error", path: "$.imports[0].id", message: "value without identity must not carry id" },
      ],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({}, {
        flowElements: [
          { $type: "bpmn:StartEvent", id: "SE_1", isInterrupting: true, parallelMultiple: false },
          { $type: "bpmn:SequenceFlow", id: "SF_1", sourceRef: "SE_1", targetRef: "SE_1" },
        ],
      })),
      "N-3",
      "N-3: incoming must match flowElements order",
      [
        {
          code: "N-3",
          level: "error",
          path: "$.rootElements[0].flowElements[0].incoming",
          message: "incoming must match flowElements order",
        },
        {
          code: "N-3",
          level: "error",
          path: "$.rootElements[0].flowElements[0].outgoing",
          message: "outgoing must match flowElements order",
        },
      ],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({ "xmlns:acme": "urn:acme" })),
      "S-3",
      "S-3: unknown slot",
      [
        { code: "S-3", level: "error", path: "$.xmlns:acme", message: "unknown slot" },
        { code: "N-4", level: "error", path: "$.xmlns:acme", message: "XML xmlns:acme" },
      ],
    );
    const prevSame = makeBaseDoc({}, {
      flowElements: [{
        $type: "bpmn:UserTask", id: "UT_1", isForCompensation: false, startQuantity: 1, completionQuantity: 1,
      }],
    });
    const curChanged = makeBaseDoc({}, {
      flowElements: [{
        $type: "bpmn:ServiceTask", id: "UT_1", isForCompensation: false, startQuantity: 1, completionQuantity: 1,
      }],
    });
    expect(lowerToSemanticXml(prevSame, { previousTree: prevSame }).diagnostics).toStrictEqual([]);
    expectLoweringCode(
      () => lowerToSemanticXml(curChanged, { previousTree: prevSame }),
      "N-5",
      "N-5: id UT_1 changed type from bpmn:UserTask to bpmn:ServiceTask",
      [{
        code: "N-5",
        level: "error",
        path: "$.rootElements[0].flowElements[0].id",
        message: "id UT_1 changed type from bpmn:UserTask to bpmn:ServiceTask",
      }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({
        rootElements: [
          { $type: "bpmn:Process", id: "P1", isExecutable: false },
          { $type: "bpmn:Collaboration", id: "C1", isClosed: false },
        ],
      })),
      "N-6",
      "N-6: rootElements order violation",
      [{ code: "N-6", level: "error", path: "$.rootElements[1]", message: "rootElements order violation" }],
    );
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc({}, {
        documentation: [{ $type: "bpmn:Documentation", id: "D1", text: "   ", textFormat: "text/plain" }],
      })),
      "N-7",
      "N-7: blank element text",
      [{
        code: "N-7",
        level: "error",
        path: "$.rootElements[0].documentation[0].text",
        message: "blank element text",
      }],
    );

    const baseTables = getLowerTables();
    const noDefsOrder = new Map(baseTables.childOrderByType);
    noDefsOrder.delete("Definitions");
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc(), {
        lowerTables: { ...baseTables, childOrderByType: noDefsOrder },
      }),
      "MISSING_CHILD_ORDER",
      "MISSING_CHILD_ORDER: no schema child order for Definitions",
    );

    const missingSlotOrder = new Map(baseTables.childOrderByType);
    missingSlotOrder.set("Definitions", ["imports"]);
    expectLoweringCode(
      () => lowerToSemanticXml(makeBaseDoc(), {
        lowerTables: { ...baseTables, childOrderByType: missingSlotOrder },
      }),
      "UNMAPPED_CHILD_SLOT",
      "UNMAPPED_CHILD_SLOT: no schema child position for Definitions.rootElements",
    );

    const absentOptionalOmitted = new Map(baseTables.childOrderByType);
    absentOptionalOmitted.set("Definitions", ["rootElements"]);
    expect(lowerToSemanticXml(makeBaseDoc(), {
      lowerTables: { ...baseTables, childOrderByType: absentOptionalOmitted },
    }).xml).toBe(
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
        "<bpmn:definitions xmlns:bpmn=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" " +
        "id=\"Defs_1\" targetNamespace=\"https://example.org/bpmn\" " +
        "expressionLanguage=\"http://www.w3.org/1999/XPath\" " +
        "typeLanguage=\"http://www.w3.org/2001/XMLSchema\">\n" +
        "  <bpmn:process id=\"Proc_1\" isExecutable=\"false\" />\n" +
        "</bpmn:definitions>\n",
    );
  });

  it("writes W-1..W-7 attributes, schema child order, mixed children+text, local slots, and escaping", () => {
    const noXsiTree = makeBaseDoc({
      rootElements: [
        {
          $type: "bpmn:Collaboration",
          id: "Col_1",
          isClosed: false,
          participants: [{
            $type: "bpmn:Participant",
            id: "Part_1",
            processRef: "Proc_1",
            participantMultiplicity: { $type: "bpmn:ParticipantMultiplicity", id: "PM_1", minimum: 0, maximum: 1 },
          }],
        },
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          isExecutable: false,
          laneSets: [{
            $type: "bpmn:LaneSet",
            id: "LS_1",
            lanes: [{
              $type: "bpmn:Lane",
              id: "Lane_1",
              childLaneSet: { $type: "bpmn:LaneSet", id: "LS_Sub" },
            }],
          }],
          flowElements: [
            {
              $type: "bpmn:StartEvent",
              id: "SE_1",
              isInterrupting: true,
              parallelMultiple: false,
              outgoing: ["SF_1"],
            },
            {
              $type: "bpmn:EndEvent",
              id: "EE_1",
              incoming: ["SF_1"],
            },
            {
              $type: "bpmn:SequenceFlow",
              id: "SF_1",
              sourceRef: "SE_1",
              targetRef: "EE_1",
              conditionExpression: {
                $type: "bpmn:Expression",
                id: "Expr_1",
                documentation: [{ $type: "bpmn:Documentation", id: "Doc_E", textFormat: "text/plain" }],
              },
            },
          ],
        },
      ],
    });
    expect(lowerToSemanticXml(noXsiTree).xml).toBe([
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
      "<bpmn:definitions xmlns:bpmn=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" " +
        "id=\"Defs_1\" targetNamespace=\"https://example.org/bpmn\" " +
        "expressionLanguage=\"http://www.w3.org/1999/XPath\" typeLanguage=\"http://www.w3.org/2001/XMLSchema\">",
      "  <bpmn:collaboration id=\"Col_1\" isClosed=\"false\">",
      "    <bpmn:participant id=\"Part_1\" processRef=\"Proc_1\">",
      "      <bpmn:participantMultiplicity id=\"PM_1\" minimum=\"0\" maximum=\"1\" />",
      "    </bpmn:participant>",
      "  </bpmn:collaboration>",
      "  <bpmn:process id=\"Proc_1\" isExecutable=\"false\">",
      "    <bpmn:laneSet id=\"LS_1\">",
      "      <bpmn:lane id=\"Lane_1\">",
      "        <bpmn:childLaneSet id=\"LS_Sub\" />",
      "      </bpmn:lane>",
      "    </bpmn:laneSet>",
      "    <bpmn:startEvent id=\"SE_1\" parallelMultiple=\"false\" isInterrupting=\"true\">",
      "      <bpmn:outgoing>SF_1</bpmn:outgoing>",
      "    </bpmn:startEvent>",
      "    <bpmn:endEvent id=\"EE_1\">",
      "      <bpmn:incoming>SF_1</bpmn:incoming>",
      "    </bpmn:endEvent>",
      "    <bpmn:sequenceFlow id=\"SF_1\" sourceRef=\"SE_1\" targetRef=\"EE_1\">",
      "      <bpmn:conditionExpression id=\"Expr_1\">",
      "        <bpmn:documentation id=\"Doc_E\" textFormat=\"text/plain\" />",
      "      </bpmn:conditionExpression>",
      "    </bpmn:sequenceFlow>",
      "  </bpmn:process>",
      "</bpmn:definitions>",
    ].join("\n") + "\n");

    const mixedAndLocalTree = makeBaseDoc({
      name: "Attr \"q\" \"r\" & 1 & <tag < 2> >\t\t\n\n\r\r",
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          isExecutable: false,
          flowElements: [
            {
              $type: "bpmn:ScriptTask",
              id: "ST_1",
              isForCompensation: false,
              startQuantity: 1,
              completionQuantity: 1,
              script: "a & 1 & <b < c> > d\r\r\n\n\"q\"",
              loopCharacteristics: {
                $type: "bpmn:MultiInstanceLoopCharacteristics",
                id: "MI_1",
                isSequential: false,
                behavior: "All",
                complexBehaviorDefinition: [{
                  $type: "bpmn:ComplexBehaviorDefinition",
                  id: "CBD_1",
                  condition: { $type: "bpmn:FormalExpression", id: "FE_CBD", body: "true" },
                  event: { $type: "bpmn:ImplicitThrowEvent", id: "ITE_CBD" },
                }],
              },
              outgoing: ["SF_1"],
            },
            {
              $type: "bpmn:EndEvent",
              id: "EE_1",
              incoming: ["SF_1"],
            },
            {
              $type: "bpmn:SequenceFlow",
              id: "SF_1",
              sourceRef: "ST_1",
              targetRef: "EE_1",
              conditionExpression: {
                $type: "bpmn:FormalExpression",
                id: "FE_Mix",
                language: "urn:l",
                documentation: [
                  { $type: "bpmn:Documentation", id: "D1", text: "Note", textFormat: "text/plain" },
                  { $type: "bpmn:Documentation", id: "D2", text: "Two", textFormat: "text/plain" },
                ],
                body: "x > 1 > 0 && y < 2 < 3 \"q\"\r\r",
              },
            },
          ],
          artifacts: [{
            $type: "bpmn:TextAnnotation",
            id: "TA_1",
            textFormat: "text/plain",
            documentation: [{ $type: "bpmn:Documentation", id: "D_TA", text: "Doc", textFormat: "text/plain" }],
            text: "a & b < c > d\r\n\"q\"",
          }],
        },
        {
          $type: "bpmn:Message",
          id: "Msg_1",
          name: "M",
        },
        {
          $type: "bpmn:CorrelationProperty",
          id: "CP_1",
          correlationPropertyRetrievalExpression: [{
            $type: "bpmn:CorrelationPropertyRetrievalExpression",
            id: "CPRE_1",
            messageRef: "Msg_1",
            messagePath: { $type: "bpmn:FormalExpression", id: "FE_MP", body: "/m" },
          }],
        },
      ],
    });
    expect(lowerToSemanticXml(mixedAndLocalTree).xml).toBe([
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
      "<bpmn:definitions xmlns:bpmn=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" " +
        "xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" " +
        "id=\"Defs_1\" name=\"Attr &quot;q&quot; &quot;r&quot; &amp; 1 &amp; &lt;tag &lt; 2&gt; &gt;" +
        "&#x9;&#x9;&#xA;&#xA;&#xD;&#xD;\" " +
        "targetNamespace=\"https://example.org/bpmn\" " +
        "expressionLanguage=\"http://www.w3.org/1999/XPath\" typeLanguage=\"http://www.w3.org/2001/XMLSchema\">",
      "  <bpmn:process id=\"Proc_1\" isExecutable=\"false\">",
      "    <bpmn:scriptTask id=\"ST_1\" isForCompensation=\"false\" startQuantity=\"1\" " +
        "completionQuantity=\"1\">",
      "      <bpmn:outgoing>SF_1</bpmn:outgoing>",
      "      <bpmn:multiInstanceLoopCharacteristics id=\"MI_1\" isSequential=\"false\" behavior=\"All\">",
      "        <bpmn:complexBehaviorDefinition id=\"CBD_1\">",
      "          <bpmn:condition id=\"FE_CBD\">true</bpmn:condition>",
      "          <bpmn:event id=\"ITE_CBD\" />",
      "        </bpmn:complexBehaviorDefinition>",
      "      </bpmn:multiInstanceLoopCharacteristics>",
      "      <bpmn:script>a &amp; 1 &amp; &lt;b &lt; c&gt; &gt; d&#xD;&#xD;\n\n\"q\"</bpmn:script>",
      "    </bpmn:scriptTask>",
      "    <bpmn:endEvent id=\"EE_1\">",
      "      <bpmn:incoming>SF_1</bpmn:incoming>",
      "    </bpmn:endEvent>",
      "    <bpmn:sequenceFlow id=\"SF_1\" sourceRef=\"ST_1\" targetRef=\"EE_1\">",
      "      <bpmn:conditionExpression xsi:type=\"bpmn:tFormalExpression\" id=\"FE_Mix\" " +
        "language=\"urn:l\"><bpmn:documentation id=\"D1\" textFormat=\"text/plain\">Note</bpmn:documentation>" +
        "<bpmn:documentation id=\"D2\" textFormat=\"text/plain\">Two</bpmn:documentation>" +
        "x &gt; 1 &gt; 0 &amp;&amp; y &lt; 2 &lt; 3 \"q\"&#xD;&#xD;</bpmn:conditionExpression>",
      "    </bpmn:sequenceFlow>",
      "    <bpmn:textAnnotation id=\"TA_1\" textFormat=\"text/plain\">",
      "      <bpmn:documentation id=\"D_TA\" textFormat=\"text/plain\">Doc</bpmn:documentation>",
      "      <bpmn:text>a &amp; b &lt; c &gt; d&#xD;\n\"q\"</bpmn:text>",
      "    </bpmn:textAnnotation>",
      "  </bpmn:process>",
      "  <bpmn:message id=\"Msg_1\" name=\"M\" />",
      "  <bpmn:correlationProperty id=\"CP_1\">",
      "    <bpmn:correlationPropertyRetrievalExpression id=\"CPRE_1\" messageRef=\"Msg_1\">",
      "      <bpmn:messagePath id=\"FE_MP\">/m</bpmn:messagePath>",
      "    </bpmn:correlationPropertyRetrievalExpression>",
      "  </bpmn:correlationProperty>",
      "</bpmn:definitions>",
    ].join("\n") + "\n");

    const inlineDesc = {
      name: "Inline",
      uri: "urn:inline&\"ns\"",
      prefix: "acme",
      xml: { tagAlias: "lowerCase", typePrefix: "t&\"x\"" },
      enumerations: [{ name: "Mode", literalValues: [{ name: "Fast" }, { name: "Safe" }] }],
      types: [
        { name: "Definitions", properties: [
          { name: "id", type: "String", isId: true, isAttr: true },
          { name: "note", type: "String" },
          { name: "mode", type: "Mode" },
          { name: "body", type: "String", isBody: true },
          { name: "wrap", type: "Wrap", xml: { serialize: "xsi:type" } },
        ] },
        { name: "Wrap", properties: [
          { name: "id", type: "String", isId: true, isAttr: true },
          { name: "leaf", type: "Leaf" },
        ] },
        { name: "SubWrap", superClass: ["Wrap"], properties: [] },
        { name: "Leaf", properties: [] },
      ],
    };
    let tierReads = 0;
    const inlineInputs = {
      descriptor: inlineDesc,
      get tiers() {
        tierReads++;
        return { core: ["Definitions", "Wrap", "SubWrap", "Leaf"], extended: [], out: [] };
      },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    };
    const inlineTables = createLowerTables({
      descriptor: inlineDesc,
      childOrder: {
        byType: { Definitions: ["note", "mode", "wrap"], Wrap: ["leaf"], SubWrap: ["leaf"], Leaf: [] },
      },
      slotNamed: { slotNamed: [] },
    });
    const inlineRes = lowerToSemanticXml({
      $type: "acme:Definitions",
      id: "D1",
      note: "n1",
      mode: "Fast",
      body: "txt",
      wrap: { $type: "acme:SubWrap", id: "W1", leaf: { $type: "acme:Leaf" } },
    }, { inputs: inlineInputs, lowerTables: inlineTables, previousTree: { $type: "acme:Definitions", id: "D1" } });
    expect(tierReads).toBe(1);
    expect(inlineRes.xml).toBe(
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
        "<acme:definitions xmlns:acme=\"urn:inline&amp;&quot;ns&quot;\" " +
        "xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" id=\"D1\">" +
        "<acme:note>n1</acme:note><acme:mode>Fast</acme:mode>" +
        "<acme:wrap xsi:type=\"acme:t&amp;&quot;x&quot;SubWrap\" id=\"W1\">" +
        "<acme:leaf /></acme:wrap>txt</acme:definitions>\n",
    );
  });

  it("runs without @sentropic/diagram-core at runtime and preserves diagnostics and profiles (L-6, L-7)", async () => {
    const beforeDigest = BPMN_V2.contentDigest;
    const seenArgs: { tree?: unknown; index?: unknown } = {};
    const defaultIndex = getTreeIndex();
    const withWarn = lowerToSemanticXml(AS_IS_TREE, {
      collectWarnings: (treeArg, indexArg) => {
        seenArgs.tree = treeArg;
        seenArgs.index = indexArg;
        return [
          { code: "C-21", level: "warn", path: "$.rootElements[0]", message: "extended type" },
          { code: "IGN", level: "error" as "warn", path: "$", message: "filtered out" },
        ] satisfies readonly LoweringDiagnostic[];
      },
    });
    expect(seenArgs.tree).toBe(AS_IS_TREE);
    expect(seenArgs.index).toBe(defaultIndex);
    expect(withWarn.xml).toBe(GOLDEN_AS_IS_XML);
    expect(withWarn.diagnostics).toStrictEqual([
      { code: "C-21", level: "warn", path: "$.rootElements[0]", message: "extended type" },
    ]);
    expect(BPMN_V2.contentDigest).toBe(beforeDigest);

    vi.resetModules();
    vi.doMock("@sentropic/diagram-core", () => {
      throw new Error("diagram-core requested at runtime");
    });
    try {
      const mod = await import("../src/bpmn-profile/lower.js");
      const isolated = mod.lowerToSemanticXml(AS_IS_TREE);
      expect(isolated.xml).toBe(GOLDEN_AS_IS_XML);
    } finally {
      vi.doUnmock("@sentropic/diagram-core");
      vi.resetModules();
    }
  });
});
