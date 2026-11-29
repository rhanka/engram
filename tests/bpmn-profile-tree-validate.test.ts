import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import {
  BPMN_ID_PATTERN,
  MAX_ARRAY_ITEMS,
  MAX_CONTAINMENT_DEPTH,
  MAX_DOCUMENT_NODES,
  isContainmentSlot,
  isPlainObject,
  type TreeFinding,
  type TreeValidationResult,
} from "../src/bpmn-profile/tree-types.js";
import { collectTreeIds, createTreeIndex, getTreeIndex, resolveNodeType } from "../src/bpmn-profile/tree-index.js";
import { checkRawTreeValues, checkSlotScalar, isXmlCharData } from "../src/bpmn-profile/tree-scalars.js";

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

describe("bpmn@2 tree validator contracts and §6.7 neutral examples (L2a-1a)", () => {
  it("pins both §6.7 neutral examples by RFC 8785 canonical SHA-256", () => {
    expect(sha256Hex(canonicalBytes(AS_IS_TREE))).toBe(
      "510bedbfafede13d314906b0ecff48c42f0d924002af7b826ab798db4d6eca36",
    );
    expect(sha256Hex(canonicalBytes(TO_BE_TREE))).toBe(
      "7944763e37fdfd038be963ea05acde94b236bb7c21d99b681a775d3f2b3b9fc8",
    );
  });

  it("defines exact limits, ID regex, plain-object guard, and containment classifier", () => {
    expect(BPMN_ID_PATTERN.source).toBe("^[A-Za-z][A-Za-z0-9_.-]{0,255}$");
    expect(MAX_ARRAY_ITEMS).toBe(10_000);
    expect(MAX_CONTAINMENT_DEPTH).toBe(64);
    expect(MAX_DOCUMENT_NODES).toBe(100_000);
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject("str")).toBe(false);

    const enums = new Set(["ProcessType"]);
    expect(isContainmentSlot({ name: "flowElements", type: "FlowElement", declaringType: "Process" }, enums))
      .toBe(true);
    expect(isContainmentSlot({ name: "id", type: "String", isId: true, declaringType: "BaseElement" }, enums))
      .toBe(false);
    expect(isContainmentSlot({ name: "id", type: "Item", isId: true, declaringType: "Item" }, enums))
      .toBe(false);
    expect(isContainmentSlot(
      { name: "processRef", type: "Process", isReference: true, declaringType: "Participant" }, enums,
    )).toBe(false);
    expect(isContainmentSlot({ name: "name", type: "String", declaringType: "BaseElement" }, enums)).toBe(false);
    expect(isContainmentSlot({ name: "processType", type: "ProcessType", declaringType: "Process" }, enums))
      .toBe(false);

    const sampleFinding: TreeFinding = { code: "S-1", level: "error", path: "$", message: "bad root" };
    const sampleResult: TreeValidationResult = { valid: false, findings: [sampleFinding] };
    expect(sampleResult.findings[0]?.code).toBe("S-1");
  });
});

describe("bpmn@2 tree index and type resolution (L2a-1b)", () => {
  it("indexes 108 usable concrete types, 9 enums, exclusions, defaults, required slots, and choices", () => {
    const index = createTreeIndex();
    expect(index.prefix).toBe("bpmn");
    expect(index.enums.size).toBe(9);
    expect(index.allTypes.size).toBe(137);
    expect(index.abstractTypes.size).toBe(17);
    expect(index.outTypes.size).toBe(12);
    expect(index.typeMap.size).toBe(108);

    const defs = index.typeMap.get("Definitions")!;
    expect(defs.excluded.has("documentation")).toBe(true);
    expect(defs.excluded.has("diagrams")).toBe(true);
    expect(defs.excluded.has("extensions")).toBe(true);
    expect(defs.slots.has("documentation")).toBe(false);
    expect(defs.required.map((r) => r.slot.name)).toStrictEqual(["targetNamespace"]);
    expect(defs.defaults.map((d) => d.name)).toStrictEqual(["expressionLanguage", "typeLanguage"]);

    const proc = index.typeMap.get("Process")!;
    expect(proc.slots.has("documentation")).toBe(true);
    expect(proc.slots.get("flowElements")?.declaringType).toBe("Process");
    expect(proc.slots.get("laneSets")?.declaringType).toBe("Process");

    const doc = index.typeMap.get("Documentation")!;
    expect(doc.excluded.has("documentation")).toBe(true);
    expect(doc.defaults.map((d) => d.name)).toStrictEqual(["textFormat"]);

    const ioSpec = index.typeMap.get("InputOutputSpecification")!;
    expect(ioSpec.required.map((r) => [r.slot.name, r.minOccurs])).toStrictEqual([
      ["inputSets", 1],
      ["outputSets", 1],
    ]);

    const potOwner = index.typeMap.get("PotentialOwner")!;
    expect(potOwner.groups).toStrictEqual([{
      declaringType: "ResourceRole",
      branches: [["resourceRef", "resourceParameterBindings"], ["resourceAssignmentExpression"]],
    }]);
    expect(index.typeMap.get("Import")?.idSlot).toBeUndefined();
    expect(index.typeMap.get("StartEvent")?.idSlot?.name).toBe("id");
    expect(getTreeIndex()).toBe(getTreeIndex());
  });

  it("resolves node $type arms and collects document ids without mutating inputs", () => {
    const index = createTreeIndex();
    expect(resolveNodeType({}, index)).toStrictEqual({ kind: "invalid-type", localType: undefined, info: undefined });
    expect(resolveNodeType({ $type: null }, index)).toStrictEqual({
      kind: "invalid-type", localType: undefined, info: undefined,
    });
    expect(resolveNodeType({ $type: "acme:Task" }, index)).toStrictEqual({
      kind: "bad-prefix", localType: undefined, info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:Missing" }, index)).toStrictEqual({
      kind: "unknown", localType: "Missing", info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:FlowNode" }, index)).toStrictEqual({
      kind: "abstract", localType: "FlowNode", info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:Choreography" }, index)).toStrictEqual({
      kind: "out", localType: "Choreography", info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:UserTask" }, index)).toStrictEqual({
      kind: "valid", localType: "UserTask", info: index.typeMap.get("UserTask"),
    });
    expect(collectTreeIds(AS_IS_TREE, index)).toHaveLength(38);
    expect(collectTreeIds(TO_BE_TREE, index)).toHaveLength(73);

    const custom = createTreeIndex(deepFreeze({
      descriptor: {
        name: "Custom", uri: "urn:custom", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [{ name: "Definitions", properties: [{ name: "id", type: "String", isId: true }] }],
      },
      tiers: { core: ["Definitions"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    }));
    expect(custom.prefix).toBe("acme");
    expect(resolveNodeType({ $type: "bpmn:Definitions" }, custom).kind).toBe("bad-prefix");
    expect(resolveNodeType({ $type: "acme:Definitions" }, custom).kind).toBe("valid");
    expect(getTreeIndex({ inputs: {
      descriptor: {
        name: "Custom", uri: "urn:custom", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [{ name: "Definitions", properties: [{ name: "id", type: "String", isId: true }] }],
      },
      tiers: { core: ["Definitions"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    } }).prefix).toBe("acme");

    const ordered = {
      $type: "bpmn:Definitions",
      id: "D1",
      rootElements: [{
        $type: "bpmn:Process",
        id: "P1",
        laneSets: [{ $type: "bpmn:LaneSet", id: "LS_1" }],
        flowElements: [{ $type: "bpmn:Task", id: "T1" }, { $type: "bpmn:Task", id: "T2" }],
      }],
    };
    expect(collectTreeIds(ordered, index)).toStrictEqual([
      { id: "D1", path: "$", type: "bpmn:Definitions" },
      { id: "P1", path: "$.rootElements[0]", type: "bpmn:Process" },
      { id: "LS_1", path: "$.rootElements[0].laneSets[0]", type: "bpmn:LaneSet" },
      { id: "T1", path: "$.rootElements[0].flowElements[0]", type: "bpmn:Task" },
      { id: "T2", path: "$.rootElements[0].flowElements[1]", type: "bpmn:Task" },
    ]);

    let cur: Record<string, unknown> = { $type: "bpmn:Process", id: "N_1" };
    const deep: Record<string, unknown> = { $type: "bpmn:Definitions", id: "D_0", rootElements: [cur] };
    for (let d = 2; d <= 65; d++) {
      const nxt = { $type: d === 65 ? "bpmn:StartEvent" : "bpmn:SubProcess", id: `N_${d}` };
      cur["flowElements"] = [nxt];
      cur = nxt;
    }
    const deepIds = collectTreeIds(deep, index);
    expect(deepIds).toHaveLength(65);
    expect(deepIds[64]).toStrictEqual({
      id: "N_64", path: `$.rootElements[0]${".flowElements[0]".repeat(63)}`, type: "bpmn:SubProcess",
    });

    const largeDocs = Array.from({ length: 99_998 }, (_, i) => ({
      $type: "bpmn:Documentation", id: `D_${i}`, text: "x",
    }));
    const largeTree = {
      $type: "bpmn:Definitions",
      id: "D_0",
      rootElements: [{ $type: "bpmn:Process", id: "P_0", documentation: largeDocs }],
    };
    const largeIds = collectTreeIds(largeTree, index);
    expect(largeIds).toHaveLength(100_000);
    expect(largeIds[99_999]).toStrictEqual({
      id: "D_99997", path: "$.rootElements[0].documentation[99997]", type: "bpmn:Documentation",
    });
  });
});

describe("bpmn@2 scalar, XML 1.0 character, id, and reference checks (L2a-1c)", () => {
  it("accepts valid XML 1.0 data including tab/LF/CR and surrogate pairs while refusing control/surrogates", () => {
    expect(isXmlCharData("")).toBe(true);
    expect(isXmlCharData("ok\t\n\r\u00e9\u4e2d\uD83D\uDE00\uFFFD")).toBe(true);
    for (const bad of ["\u0000", "\u0007", "\u000B", "\u000C", "\u001F", "\uD800", "\uD800x", "\uDC00", "\uDFFF",
      "\uFFFE", "\uFFFF"]) {
      expect(isXmlCharData(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it("checks raw nested values for S-8 null and S-9 XML characters without looping on cycles", () => {
    const out: TreeFinding[] = [];
    const emit = (code: TreeFinding["code"], path: string, message: string) => {
      out.push({ code, level: "error", path, message });
    };
    const cyc: Record<string, unknown> = { ok: "yes", bad: null, arr: ["\u0007"] };
    cyc["self"] = cyc;
    const arrCyc: unknown[] = ["\u0007"];
    arrCyc.push(arrCyc);
    cyc["arrCyc"] = arrCyc;
    const sharedObj = { bad: null };
    const sharedArr = [null];
    cyc["d1"] = sharedObj;
    cyc["d2"] = sharedObj;
    cyc["a1"] = sharedArr;
    cyc["a2"] = sharedArr;
    cyc["bad\u0007key"] = "ok";
    checkRawTreeValues(cyc, "$.extra", emit, new Set());
    expect(out).toStrictEqual([
      { code: "S-8", level: "error", path: "$.extra.bad", message: "null value is not allowed" },
      { code: "S-9", level: "error", path: "$.extra.arr[0]", message: "invalid XML 1.0 character" },
      { code: "S-9", level: "error", path: "$.extra.arrCyc[0]", message: "invalid XML 1.0 character" },
      { code: "S-8", level: "error", path: "$.extra.d1.bad", message: "null value is not allowed" },
      { code: "S-8", level: "error", path: "$.extra.d2.bad", message: "null value is not allowed" },
      { code: "S-8", level: "error", path: "$.extra.a1[0]", message: "null value is not allowed" },
      { code: "S-8", level: "error", path: "$.extra.a2[0]", message: "null value is not allowed" },
      { code: "S-9", level: "error", path: "$.extra.bad\u0007key", message: "invalid XML 1.0 character in key" },
    ]);
  });

  it("validates S-4 scalars, S-5 ids, S-7 references, and S-9 string characters", () => {
    const index = createTreeIndex();
    const docIds = new Set(["Task_1"]);
    const seenIds = new Set<string>();
    const out: TreeFinding[] = [];
    const ctx = {
      index, docIds, seenIds,
      emit: (code: TreeFinding["code"], path: string, message: string) => {
        out.push({ code, level: "error", path, message });
      },
    };
    checkSlotScalar("Task_1", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.id", ctx);
    checkSlotScalar("Task_1", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.x.id", ctx);
    checkSlotScalar("_bad", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.y.id", ctx);
    checkSlotScalar(1, { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.z.id", ctx);
    checkSlotScalar("A\u0007", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.w.id", ctx);
    checkSlotScalar("Task_1", {
      name: "sourceRef", type: "FlowNode", isReference: true, declaringType: "SequenceFlow",
    }, "$.sf.sourceRef", ctx);
    checkSlotScalar("Nope", {
      name: "targetRef", type: "FlowNode", isReference: true, declaringType: "SequenceFlow",
    }, "$.sf.targetRef", ctx);
    checkSlotScalar("A\u0007", {
      name: "targetRef", type: "FlowNode", isReference: true, declaringType: "SequenceFlow",
    }, "$.sf.badRef", ctx);
    checkSlotScalar(1.5, { name: "startQuantity", type: "Integer", declaringType: "Activity" }, "$.t.sq", ctx);
    checkSlotScalar("Diverging", {
      name: "gatewayDirection", type: "GatewayDirection", declaringType: "Gateway",
    }, "$.g.gd", ctx);
    checkSlotScalar("Bad", {
      name: "gatewayDirection", type: "GatewayDirection", declaringType: "Gateway",
    }, "$.g.gd2", ctx);
    checkSlotScalar("A\u0007", {
      name: "gatewayDirection", type: "GatewayDirection", declaringType: "Gateway",
    }, "$.g.gd3", ctx);
    checkSlotScalar("1.5\u0007", { name: "r", type: "Real", declaringType: "Custom" }, "$.c.r", ctx);
    expect(out).toStrictEqual([
      { code: "S-5", level: "error", path: "$.x.id", message: "duplicate id Task_1" },
      { code: "S-5", level: "error", path: "$.y.id", message: "invalid id _bad" },
      { code: "S-5", level: "error", path: "$.z.id", message: "id must be a string" },
      { code: "S-9", level: "error", path: "$.w.id", message: "invalid XML 1.0 character" },
      { code: "S-5", level: "error", path: "$.w.id", message: "invalid id A\u0007" },
      { code: "S-7", level: "error", path: "$.sf.targetRef", message: "Nope resolves to nothing" },
      { code: "S-9", level: "error", path: "$.sf.badRef", message: "invalid XML 1.0 character" },
      { code: "S-7", level: "error", path: "$.sf.badRef", message: "A\u0007 resolves to nothing" },
      { code: "S-4", level: "error", path: "$.t.sq", message: "expected Integer" },
      { code: "S-4", level: "error", path: "$.g.gd2", message: "invalid literal Bad for GatewayDirection" },
      { code: "S-9", level: "error", path: "$.g.gd3", message: "invalid XML 1.0 character" },
      { code: "S-4", level: "error", path: "$.g.gd3", message: "invalid literal A\u0007 for GatewayDirection" },
      { code: "S-4", level: "error", path: "$.c.r", message: "unsupported scalar type Real" },
    ]);
  });
});
